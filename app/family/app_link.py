"""
FAMILY: signing in to the Dar Android app through the phone's browser.

Passkeys belong to the https Tailscale address. Inside the app the page is
served from https://localhost, where the phone will not use them, so the app
opens Dar in the browser instead. Once signed in there, the browser asks for a
one-time code and hands it back to the app (app.dar.family://signed-in), and
the app trades it here for its own session.

The app makes a random verifier and sends only its SHA-256 ("challenge") to
the browser, as in OAuth PKCE: a code caught by anything else on the phone is
useless without the verifier, which never leaves the app. A code lasts two
minutes and works once.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api import deps
from app.core.config import settings
from app.core.http.error_handling import MedicalRecordsAPIException
from app.core.logging.config import get_logger
from app.core.logging.helpers import log_security_event
from app.models.user import User

logger = get_logger(__name__, "app")

router = APIRouter()

CODE_TYPE = "family_app_link"
CODE_SECONDS = 120

_used: dict[str, float] = {}
_used_lock = threading.Lock()


class CodeIn(BaseModel):
    challenge: str = Field(..., min_length=43, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")


class RedeemIn(BaseModel):
    code: str = Field(..., max_length=2000)
    verifier: str = Field(..., min_length=43, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")


def _error(code: str, message: str, http_status: int = 400):
    return MedicalRecordsAPIException(
        error_code=code, http_status_code=http_status, message=message
    )


def challenge_of(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def _first_use(jti: str) -> bool:
    now = time.monotonic()
    with _used_lock:
        for key in [k for k, t in _used.items() if t < now]:
            _used.pop(key, None)
        if jti in _used:
            return False
        _used[jti] = now + CODE_SECONDS + 60
        return True


@router.post("/code")
def make_code(body: CodeIn, current_user: User = Depends(deps.get_current_user)):
    """Signed in in the browser: a one-time code for the app."""
    now = datetime.now(timezone.utc)
    payload = {
        "typ": CODE_TYPE,
        "uid": current_user.id,
        "ch": body.challenge,
        "jti": secrets.token_urlsafe(16),
        "iat": now,
        "exp": now + timedelta(seconds=CODE_SECONDS),
    }
    return {"code": jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)}


@router.post("/redeem")
def redeem_code(body: RedeemIn, request: Request, db: Session = Depends(deps.get_db)):
    """In the app: the code and the verifier give the app its own session."""
    from app.services.auth_session import complete_login

    try:
        payload = jwt.decode(body.code, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.PyJWTError:
        raise _error("APP_LINK_EXPIRED", "That took too long. Please sign in again.", 401)
    if payload.get("typ") != CODE_TYPE:
        raise _error("APP_LINK_EXPIRED", "That took too long. Please sign in again.", 401)
    if not secrets.compare_digest(challenge_of(body.verifier), str(payload.get("ch", ""))):
        log_security_event(logger, "app_link_failed", request, "App sign-in code with wrong verifier")
        raise _error("APP_LINK_FAILED", "That sign-in did not work. Please try again.", 401)
    if not _first_use(str(payload.get("jti", ""))):
        log_security_event(logger, "app_link_failed", request, "App sign-in code used twice")
        raise _error("APP_LINK_FAILED", "That sign-in did not work. Please try again.", 401)

    user = db.query(User).filter(User.id == payload.get("uid")).first()
    if not user or not user.is_active:
        raise _error("APP_LINK_FAILED", "That sign-in did not work. Please try again.", 401)

    return complete_login(
        db,
        user,
        request,
        method="app_link",
        activity_description=f"User signed in to the Android app: {user.username}",
        log_event_name="app_link_login_success",
    )
