"""Firebase start-up and token checking, with a stand-in for firebase_admin (no real Firebase needed).
Run from backend/:  pytest -q tests/test_firebase_init.py"""
import sys
import types

import pytest

from app import firebase_init
from app.firebase_init import FirebaseSetupError, init_firebase, verify_token


@pytest.fixture
def fake(monkeypatch, tmp_path):
    """Install a fake firebase_admin package and return a record of what was called."""
    calls = {"init": [], "verify": []}
    fb = types.ModuleType("firebase_admin")
    fb._apps = {}

    def initialize_app(cred=None):
        calls["init"].append(cred)
        fb._apps["[DEFAULT]"] = object()

    fb.initialize_app = initialize_app
    creds = types.ModuleType("firebase_admin.credentials")
    creds.Certificate = lambda path: ("CERT", path)
    auth = types.ModuleType("firebase_admin.auth")

    def verify_id_token(token):
        calls["verify"].append(token)
        if not fb._apps:  # the real SDK fails like this when initialize_app() was never called
            raise ValueError("The default Firebase app does not exist. Make sure to initialize the SDK.")
        if token == "bad":
            raise ValueError("Token has wrong signature")
        return {"uid": "user-123"}

    auth.verify_id_token = verify_id_token
    fb.credentials, fb.auth = creds, auth
    for name, mod in {"firebase_admin": fb, "firebase_admin.credentials": creds, "firebase_admin.auth": auth}.items():
        monkeypatch.setitem(sys.modules, name, mod)
    monkeypatch.setattr(firebase_init, "BACKEND_DIR", tmp_path)
    monkeypatch.delenv("GOOGLE_APPLICATION_CREDENTIALS", raising=False)
    return types.SimpleNamespace(calls=calls, fb=fb, dir=tmp_path)


def test_verify_token_starts_firebase_first_the_original_bug(fake):
    """Before the fix, verify was called with Firebase never started, so every sign-in failed."""
    assert verify_token("good") == "user-123"
    assert len(fake.calls["init"]) == 1


def test_started_only_once(fake):
    verify_token("good")
    verify_token("good")
    init_firebase()
    assert len(fake.calls["init"]) == 1


def test_relative_key_path_is_resolved_from_backend_folder(fake, monkeypatch):
    (fake.dir / "serviceAccountKey.json").write_text("{}")
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", "./serviceAccountKey.json")
    init_firebase()
    kind, path = fake.calls["init"][0]
    assert kind == "CERT" and path.endswith("serviceAccountKey.json") and str(fake.dir) in path


def test_missing_key_file_gives_plain_message(fake, monkeypatch):
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", "./serviceAccountKey.json")
    with pytest.raises(FirebaseSetupError, match="not found.*serviceAccountKey.json"):
        init_firebase()


def test_bad_key_file_contents_are_reported(fake, monkeypatch):
    (fake.dir / "k.json").write_text("not json")
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", "k.json")
    fake.fb.credentials.Certificate = lambda p: (_ for _ in ()).throw(ValueError("Invalid certificate"))
    with pytest.raises(FirebaseSetupError, match="Could not start Firebase: ValueError"):
        init_firebase()


def test_bad_token_is_not_a_setup_error(fake):
    with pytest.raises(ValueError):
        verify_token("bad")


def test_missing_package_is_explained(monkeypatch):
    monkeypatch.setitem(sys.modules, "firebase_admin", None)   # makes `import firebase_admin` fail
    with pytest.raises(FirebaseSetupError, match="pip install"):
        init_firebase()
