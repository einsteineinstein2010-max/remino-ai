"""One place that starts the Firebase Admin SDK, used by BOTH sign-in checking (auth.py)
and the Firestore database (db.py). Starting it only inside the database code was a bug:
the sign-in check runs first, so the very first request always failed.

Plain Python (no FastAPI) so it can be tested on its own.
"""
from __future__ import annotations

import os
import threading
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
_lock = threading.Lock()


class FirebaseSetupError(Exception):
    """Firebase is not set up correctly on the server. The message is safe to show the user."""


def init_firebase() -> None:
    """Start Firebase Admin once. Raises FirebaseSetupError with a plain-English reason."""
    try:
        import firebase_admin
    except ImportError:
        raise FirebaseSetupError("The firebase-admin package is missing. Run: pip install -r requirements.txt")

    with _lock:
        if firebase_admin._apps:
            return
        configured = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "").strip()
        inline = os.environ.get("FIREBASE_CREDENTIALS_JSON", "").strip()
        try:
            if inline:
                # Cloud hosting: the whole key file pasted into one environment variable.
                import json

                from firebase_admin import credentials

                try:
                    info = json.loads(inline)
                except ValueError:
                    raise FirebaseSetupError("FIREBASE_CREDENTIALS_JSON is not valid JSON. Paste the whole key file.")
                firebase_admin.initialize_app(credentials.Certificate(info))
            elif configured:
                path = Path(configured)
                if not path.is_absolute():
                    path = BACKEND_DIR / path          # relative to backend/, not the launch folder
                if not path.is_file():
                    raise FirebaseSetupError(
                        f"Firebase key file not found at {path}. Put the downloaded key there and name it "
                        "exactly serviceAccountKey.json (check it is not serviceAccountKey.json.json)."
                    )
                from firebase_admin import credentials

                firebase_admin.initialize_app(credentials.Certificate(str(path)))
            else:
                firebase_admin.initialize_app()
        except FirebaseSetupError:
            raise
        except Exception as e:
            raise FirebaseSetupError(f"Could not start Firebase: {type(e).__name__}: {str(e)[:150]}")


def verify_token(token: str) -> str:
    """Return the user id for a valid Firebase ID token. Raises if the token is bad."""
    init_firebase()
    from firebase_admin import auth as fb_auth

    return fb_auth.verify_id_token(token)["uid"]
