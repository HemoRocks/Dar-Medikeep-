"""FAMILY: sign in with a passkey (WebAuthn).

A signed-in user adds a passkey in Settings; the phone or laptop keeps it and
unlocks it with Face ID, a fingerprint or the screen PIN. On the sign-in page
the browser offers the saved passkey, and the server checks its signature
against the stored public key. Passkeys are discoverable, so no username is
needed.

Passkeys only work over HTTPS (or on localhost). The relying party (the
address the passkey belongs to) is taken from FAMILY_WEBAUTHN_RP_ID and
FAMILY_WEBAUTHN_ORIGINS when set, for example:

    FAMILY_WEBAUTHN_RP_ID=ta4012nas.tail97bae3.ts.net
    FAMILY_WEBAUTHN_ORIGINS=https://ta4012nas.tail97bae3.ts.net

Without them the address the browser is on is used, as long as it matches
the address the request was sent to.

The challenge of each ceremony travels in a short-lived signed token, so the
server keeps no state between the two steps.
"""

from __future__ import annotations

import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from urllib.parse import urlparse

import jwt
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.api import deps
from app.core.config import settings
from app.core.http.error_handling import MedicalRecordsAPIException
from app.core.logging.config import get_logger
from app.core.logging.helpers import log_security_event
from app.family.passkey_models import FamilyPasskey
from app.models.base import get_utc_now
from app.models.user import User

logger = get_logger(__name__, "app")

router = APIRouter()

RP_NAME = os.getenv("FAMILY_WEBAUTHN_RP_NAME", "Dar")
STATE_TYPE = "family_webauthn"
STATE_MINUTES = 5
MAX_PASSKEYS = 20


def _error(code: str, message: str, http_status: int = 400):
    return MedicalRecordsAPIException(
        error_code=code, http_status_code=http_status, message=message
    )


# ---------- Which address the passkeys belong to ----------


def _host_only(value: Optional[str]) -> str:
    return (value or "").split(",")[0].strip().split(":")[0].lower()


def relying_party(request: Request) -> tuple[str, list[str]]:
    """(rp_id, allowed origins) for this request."""
    rp_id = os.getenv("FAMILY_WEBAUTHN_RP_ID", "").strip().lower()
    origins = [
        o.strip().rstrip("/")
        for o in os.getenv("FAMILY_WEBAUTHN_ORIGINS", "").split(",")
        if o.strip()
    ]
    if rp_id:
        return rp_id, origins or [f"https://{rp_id}"]

    origin = (request.headers.get("origin") or "").rstrip("/")
    parsed = urlparse(origin)
    host = (parsed.hostname or "").lower()
    request_hosts = {
        _host_only(request.headers.get("host")),
        _host_only(request.headers.get("x-forwarded-host")),
    }
    secure = parsed.scheme == "https" or host in ("localhost", "127.0.0.1")
    if not host or host not in request_hosts or not secure:
        raise _error(
            "PASSKEY_NOT_AVAILABLE",
            "Passkeys need the app's https address.",
        )
    return host, [origin]


# ---------- Signed ceremony state ----------


def _make_state(purpose: str, challenge: bytes, user_id: Optional[int] = None) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "typ": STATE_TYPE,
        "purpose": purpose,
        "challenge": bytes_to_base64url(challenge),
        "uid": user_id,
        "iat": now,
        "exp": now + timedelta(minutes=STATE_MINUTES),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def _read_state(token: str, purpose: str) -> dict:
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
    except jwt.PyJWTError:
        raise _error("PASSKEY_EXPIRED", "That took too long. Please try again.")
    if payload.get("typ") != STATE_TYPE or payload.get("purpose") != purpose:
        raise _error("PASSKEY_EXPIRED", "That took too long. Please try again.")
    return payload


def _transports(value: Optional[str]) -> Optional[list[AuthenticatorTransport]]:
    if not value:
        return None
    out = []
    for item in value.split(","):
        try:
            out.append(AuthenticatorTransport(item))
        except ValueError:
            continue
    return out or None


def _device_name(request: Request) -> str:
    ua = request.headers.get("user-agent", "")
    for pattern, name in (
        (r"iPhone", "iPhone"),
        (r"iPad", "iPad"),
        (r"Android", "Android phone"),
        (r"Macintosh", "Mac"),
        (r"Windows", "Windows PC"),
        (r"Linux", "Linux PC"),
    ):
        if re.search(pattern, ua):
            return name
    return "Passkey"


# ---------- Schemas ----------


class RegisterVerify(BaseModel):
    state: str
    credential: dict[str, Any]
    name: Optional[str] = Field(None, max_length=100)


class LoginVerify(BaseModel):
    state: str
    credential: dict[str, Any]


class Rename(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)


def _passkey_out(p: FamilyPasskey) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "last_used_at": p.last_used_at.isoformat() if p.last_used_at else None,
    }


# ---------- Managing passkeys (signed in) ----------


@router.get("/")
def list_passkeys(
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    rows = (
        db.query(FamilyPasskey)
        .filter(FamilyPasskey.user_id == current_user.id)
        .order_by(FamilyPasskey.created_at)
        .all()
    )
    return [_passkey_out(p) for p in rows]


@router.post("/register/options")
def register_options(
    request: Request,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    rp_id, _ = relying_party(request)
    existing = (
        db.query(FamilyPasskey).filter(FamilyPasskey.user_id == current_user.id).all()
    )
    if len(existing) >= MAX_PASSKEYS:
        raise _error("PASSKEY_LIMIT", "You already have the most passkeys allowed.")

    challenge = secrets.token_bytes(32)
    options = generate_registration_options(
        rp_id=rp_id,
        rp_name=RP_NAME,
        user_id=str(current_user.id).encode(),
        user_name=current_user.username,
        user_display_name=current_user.full_name or current_user.username,
        challenge=challenge,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
        exclude_credentials=[
            PublicKeyCredentialDescriptor(
                id=p.credential_id, transports=_transports(p.transports)
            )
            for p in existing
        ],
    )
    return {
        "options": options_to_json(options),
        "state": _make_state("register", challenge, current_user.id),
    }


@router.post("/register/verify", status_code=status.HTTP_201_CREATED)
def register_verify(
    body: RegisterVerify,
    request: Request,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    state = _read_state(body.state, "register")
    if state.get("uid") != current_user.id:
        raise _error("PASSKEY_EXPIRED", "That took too long. Please try again.")
    rp_id, origins = relying_party(request)
    try:
        verified = verify_registration_response(
            credential=body.credential,
            expected_challenge=base64url_to_bytes(state["challenge"]),
            expected_rp_id=rp_id,
            expected_origin=origins,
        )
    except Exception as e:
        logger.info("Passkey registration failed", extra={"reason": str(e)[:200]})
        raise _error("PASSKEY_FAILED", "The passkey could not be saved.")

    exists = (
        db.query(FamilyPasskey)
        .filter(FamilyPasskey.credential_id == verified.credential_id)
        .first()
    )
    if exists:
        raise _error("PASSKEY_EXISTS", "This passkey is already saved.")

    transports = (body.credential.get("response") or {}).get("transports") or []
    passkey = FamilyPasskey(
        user_id=current_user.id,
        credential_id=verified.credential_id,
        public_key=verified.credential_public_key,
        sign_count=verified.sign_count,
        transports=",".join(str(t) for t in transports)[:200] or None,
        name=(body.name or "").strip()[:100] or _device_name(request),
    )
    db.add(passkey)
    db.commit()
    db.refresh(passkey)
    log_security_event(
        logger,
        "passkey_added",
        request,
        f"Passkey added for {current_user.username}",
        user_id=current_user.id,
        username=current_user.username,
    )
    return _passkey_out(passkey)


@router.patch("/{passkey_id}")
def rename_passkey(
    passkey_id: int,
    body: Rename,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    passkey = (
        db.query(FamilyPasskey)
        .filter(
            FamilyPasskey.id == passkey_id, FamilyPasskey.user_id == current_user.id
        )
        .first()
    )
    if not passkey:
        raise _error("PASSKEY_NOT_FOUND", "Passkey not found.", 404)
    passkey.name = body.name.strip()
    db.commit()
    return _passkey_out(passkey)


@router.delete("/{passkey_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_passkey(
    passkey_id: int,
    request: Request,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    passkey = (
        db.query(FamilyPasskey)
        .filter(
            FamilyPasskey.id == passkey_id, FamilyPasskey.user_id == current_user.id
        )
        .first()
    )
    if not passkey:
        raise _error("PASSKEY_NOT_FOUND", "Passkey not found.", 404)
    db.delete(passkey)
    db.commit()
    log_security_event(
        logger,
        "passkey_removed",
        request,
        f"Passkey removed for {current_user.username}",
        user_id=current_user.id,
        username=current_user.username,
    )


# ---------- Signing in (not signed in yet) ----------


@router.post("/login/options")
def login_options(request: Request):
    if settings.SSO_ONLY_MODE:
        raise _error("PASSKEY_NOT_AVAILABLE", "Sign in with single sign-on.", 403)
    rp_id, _ = relying_party(request)
    challenge = secrets.token_bytes(32)
    options = generate_authentication_options(
        rp_id=rp_id,
        challenge=challenge,
        user_verification=UserVerificationRequirement.PREFERRED,
    )
    return {
        "options": options_to_json(options),
        "state": _make_state("login", challenge),
    }


@router.post("/login/verify")
def login_verify(
    body: LoginVerify,
    request: Request,
    db: Session = Depends(deps.get_db),
):
    from app.services.auth_session import complete_login

    if settings.SSO_ONLY_MODE:
        raise _error("PASSKEY_NOT_AVAILABLE", "Sign in with single sign-on.", 403)
    state = _read_state(body.state, "login")
    rp_id, origins = relying_party(request)

    raw_id = body.credential.get("rawId") or body.credential.get("id") or ""
    try:
        credential_id = base64url_to_bytes(raw_id)
    except Exception:
        raise _error("PASSKEY_UNKNOWN", "This passkey is not saved in Dar.", 401)

    passkey = (
        db.query(FamilyPasskey)
        .filter(FamilyPasskey.credential_id == credential_id)
        .first()
    )
    user = db.query(User).filter(User.id == passkey.user_id).first() if passkey else None
    if not passkey or not user or not user.is_active:
        log_security_event(
            logger, "passkey_login_failed", request, "Unknown passkey used to sign in"
        )
        raise _error("PASSKEY_UNKNOWN", "This passkey is not saved in Dar.", 401)

    try:
        verified = verify_authentication_response(
            credential=body.credential,
            expected_challenge=base64url_to_bytes(state["challenge"]),
            expected_rp_id=rp_id,
            expected_origin=origins,
            credential_public_key=passkey.public_key,
            credential_current_sign_count=passkey.sign_count or 0,
        )
    except Exception as e:
        log_security_event(
            logger,
            "passkey_login_failed",
            request,
            f"Passkey check failed for {user.username}",
            user_id=user.id,
            username=user.username,
            reason=str(e)[:200],
        )
        raise _error("PASSKEY_FAILED", "That passkey did not work.", 401)

    passkey.sign_count = verified.new_sign_count
    passkey.last_used_at = get_utc_now()
    db.commit()

    return complete_login(
        db,
        user,
        request,
        method="passkey",
        activity_description=f"User signed in with a passkey: {user.username}",
        log_event_name="passkey_login_success",
    )
