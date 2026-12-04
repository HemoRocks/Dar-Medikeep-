"""FAMILY: stay signed in.

Sessions last FAMILY_STAY_SIGNED_IN_DAYS (30 by default) instead of hours, and
the session cookie is renewed whenever it is past half its life and the app
is used, so a family member who opens Dar now and then is never signed out.
Signing out, changing the password or "sign out everywhere" still end the
session, because the renewed token keeps the same session version.

Set FAMILY_STAY_SIGNED_IN_DAYS=0 to keep upstream's behaviour.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import jwt
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from app.core.config import settings
from app.core.logging.config import get_logger

logger = get_logger(__name__, "app")


def stay_signed_in_minutes() -> int:
    try:
        days = float(os.getenv("FAMILY_STAY_SIGNED_IN_DAYS", "30"))
    except ValueError:
        days = 30
    return max(0, int(days * 24 * 60))


def renewed_token(token: str) -> tuple[str, int] | None:
    """A fresh copy of a valid access token past half its life, with its
    lifetime in seconds, or None when it needs no renewal."""
    if stay_signed_in_minutes() <= 0:
        return None
    try:
        claims = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.PyJWTError:
        return None
    exp, iat = claims.get("exp"), claims.get("iat")
    if not isinstance(exp, (int, float)) or not isinstance(iat, (int, float)):
        return None
    if claims.get("typ") != "access":
        return None
    lifetime = exp - iat
    now = datetime.now(timezone.utc).timestamp()
    if lifetime <= 0 or now - iat < lifetime / 2:
        return None
    lifetime = max(lifetime, stay_signed_in_minutes() * 60)
    issued = datetime.now(timezone.utc)
    claims.update(
        {"iat": issued, "exp": issued + timedelta(seconds=lifetime)}
    )
    return (
        jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.ALGORITHM),
        int(lifetime),
    )


class SessionRenewalMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        token = request.cookies.get(settings.AUTH_COOKIE_NAME)
        # Only after a request the session was good for, and never when the
        # response itself sets or clears the cookie (sign-in, sign-out).
        if (
            not token
            or response.status_code >= 400
            or not request.url.path.startswith("/api/")
            or any(
                h.startswith(settings.AUTH_COOKIE_NAME.encode() + b"=")
                for k, h in response.raw_headers
                if k.lower() == b"set-cookie"
            )
        ):
            return response
        try:
            renewed = renewed_token(token)
        except Exception:  # never break a request over this
            logger.warning("Session renewal failed", exc_info=True)
            return response
        if renewed:
            from app.core.utils.cookie_auth import set_auth_cookie

            new_token, seconds = renewed
            set_auth_cookie(response, new_token, max_age_minutes=seconds // 60)
        return response
