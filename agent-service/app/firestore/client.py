"""Firebase Admin initialization and Firestore client singleton."""

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials, firestore
from google.cloud.firestore import Client as FirestoreClient

_app: firebase_admin.App | None = None
_db: FirestoreClient | None = None


def _initialize() -> None:
    global _app, _db
    if _app is not None:
        return
    # Uses Application Default Credentials on Cloud Run,
    # or GOOGLE_APPLICATION_CREDENTIALS locally.
    cred = credentials.ApplicationDefault()
    _app = firebase_admin.initialize_app(cred)
    _db = firestore.client()


def get_db() -> FirestoreClient:
    """Return a Firestore client, initializing Firebase Admin on first call."""
    _initialize()
    assert _db is not None
    return _db


def verify_firebase_id_token(id_token: str) -> dict:
    """Verify a Firebase ID token and return its decoded claims.

    Raises if the token is invalid, expired, or not issued for this project.
    Used to authenticate the end user behind the OAuth consent callback so a
    caller cannot bind an arbitrary UID to an authorization request.
    """
    _initialize()
    return firebase_auth.verify_id_token(id_token, app=_app)
