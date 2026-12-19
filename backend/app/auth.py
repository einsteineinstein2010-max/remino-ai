"""Authentication.

Production: verifies a Firebase ID token sent as `Authorization: Bearer <token>`.
Development (DEV_AUTH=true): accepts `Bearer dev:<uid>` so the app can be tested
without Firebase set up. Turn DEV_AUTH off before deploying.

HTTPBearer (rather than a plain Header parameter) makes the /docs page show an
"Authorize" button; Swagger UI ignores plain header parameters named Authorization.
"""
import logging
from typing import Optional

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .config import settings
from .firebase_init import FirebaseSetupError, verify_token
from .services import presence

log = logging.getLogger("remino.auth")
bearer_scheme = HTTPBearer(auto_error=False)


def current_user(creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme)) -> str:
    token = creds.credentials.strip() if creds else ""
    if not token:
        raise HTTPException(status_code=401, detail="Missing bearer token")

    if settings.DEV_AUTH and token.startswith("dev:") and len(token) > 4:
        presence.mark(token[4:])
        return token[4:]

    try:
        uid = verify_token(token)
        presence.mark(uid)  # for the green "online" dot in Family; memory only, no database
        return uid
    except FirebaseSetupError as e:
        # A server setup problem, not the user's fault: say so (the app shows this text).
        log.error("Firebase setup problem: %s", e)
        raise HTTPException(status_code=503, detail=f"Server setup problem: {e}")
    except Exception as e:
        # The real reason goes in the server log (never the token itself).
        log.warning("Sign-in token rejected: %s: %s", type(e).__name__, str(e)[:200])
        raise HTTPException(status_code=401, detail="Invalid or expired token")
