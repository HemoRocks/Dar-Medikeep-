"""
FAMILY: fingerprint sign-in for the Dar Android app.

Passkeys belong to Dar's Tailscale web address, and Android only lets an app
use a website's passkeys after Google has checked the website, which it
can't reach. So the app makes its own key instead: an EC P-256 key pair in
the phone's secure hardware that can sign only right after a fingerprint
(or face, or screen lock). The phone sends Dar the public half once, while
signed in; to sign in later it signs a one-time challenge from here.

The private half never leaves the phone. Signing out keeps it, so the next
sign-in can use it; "Turn off" on the app's Sync page deletes both halves.
"""

from __future__ import annotations

import base64
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import load_der_public_key
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api import deps
from app.core.config import settings
from app.core.http.error_handling import MedicalRecordsAPIException
from app.core.logging.config import get_logger
from app.core.logging.helpers import log_security_event
from app.family.device_key_models import FamilyDeviceKey
from app.models.base import get_utc_now
from app.models.user import User

logger = get_logger(__name__, "app")

router = APIRouter()

STATE_TYPE = "family_device_key"
STATE_SECONDS = 120
MAX_KEYS = 20


def _error(code: str, message: str, http_status: int = 400):
    return MedicalRecordsAPIException(
        error_code=code, http_status_code=http_status, message=message
    )


def _b64(value: str) -> bytes:
    value = value.strip().replace("-", "+").replace("_", "/")
    return base64.b64decode(value + "=" * (-len(value) % 4))


class RegisterIn(BaseModel):
    public_key: str = Field(..., max_length=1000)
    name: Optional[str] = Field(None, max_length=100)


class ChallengeIn(BaseModel):
    key_id: str = Field(..., max_length=64)


class LoginIn(BaseModel):
    key_id: str = Field(..., max_length=64)
    state: str = Field(..., max_length=2000)
    signature: str = Field(..., max_length=500)


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_key(
    body: RegisterIn,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    try:
        der = _b64(body.public_key)
        key = load_der_public_key(der)
    except Exception:
        raise _error("DEVICE_KEY_INVALID", "That key could not be read.")
    if not isinstance(key, ec.EllipticCurvePublicKey) or key.curve.name != "secp256r1":
        raise _error("DEVICE_KEY_INVALID", "That key could not be read.")
    count = db.query(FamilyDeviceKey).filter(FamilyDeviceKey.user_id == current_user.id).count()
    if count >= MAX_KEYS:
        raise _error("DEVICE_KEY_LIMIT", "Too many phones are set up. Remove one first.")
    row = FamilyDeviceKey(
        user_id=current_user.id,
        key_id=secrets.token_urlsafe(24),
        public_key=der,
        name=(body.name or "Android phone").strip()[:100] or "Android phone",
    )
    db.add(row)
    db.commit()
    return {"key_id": row.key_id}


@router.delete("/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_key(
    key_id: str,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    db.query(FamilyDeviceKey).filter(
        FamilyDeviceKey.key_id == key_id, FamilyDeviceKey.user_id == current_user.id
    ).delete()
    db.commit()


@router.post("/challenge")
def challenge(body: ChallengeIn):
    now = datetime.now(timezone.utc)
    nonce = secrets.token_urlsafe(32)
    state = jwt.encode(
        {
            "typ": STATE_TYPE,
            "kid": body.key_id,
            "nonce": nonce,
            "iat": now,
            "exp": now + timedelta(seconds=STATE_SECONDS),
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )
    # the phone signs these exact bytes
    return {"challenge": nonce, "state": state}


@router.post("/login")
def login(body: LoginIn, request: Request, db: Session = Depends(deps.get_db)):
    from app.services.auth_session import complete_login

    failed = _error("DEVICE_KEY_FAILED", "Fingerprint sign-in did not work. Use your password.", 401)
    try:
        state = jwt.decode(body.state, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.PyJWTError:
        raise _error("DEVICE_KEY_EXPIRED", "That took too long. Please try again.", 401)
    if state.get("typ") != STATE_TYPE or state.get("kid") != body.key_id:
        raise failed

    row = db.query(FamilyDeviceKey).filter(FamilyDeviceKey.key_id == body.key_id).first()
    user = db.query(User).filter(User.id == row.user_id).first() if row else None
    if not row or not user or not user.is_active:
        log_security_event(logger, "device_key_login_failed", request, "Unknown app key")
        raise _error("DEVICE_KEY_UNKNOWN", "Fingerprint sign-in is not set up any more. Use your password.", 401)
    try:
        load_der_public_key(row.public_key).verify(
            _b64(body.signature), state["nonce"].encode("ascii"), ec.ECDSA(hashes.SHA256())
        )
    except (InvalidSignature, ValueError):
        log_security_event(
            logger, "device_key_login_failed", request, f"Bad app key signature for {user.username}",
            user_id=user.id,
        )
        raise failed

    row.last_used_at = get_utc_now()
    db.commit()
    return complete_login(
        db,
        user,
        request,
        method="device_key",
        activity_description=f"User signed in to the Android app with a fingerprint: {user.username}",
        log_event_name="device_key_login_success",
    )
