"""Firebase Admin initialization and Firestore client singleton."""

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials, firestore
from google.cloud.firestore import Client as FirestoreClient

_app: firebase_admin.App | None = None
_db: FirestoreClient | None = None


def _ensure_app() -> None:
    global _app
    if _app is not None:
        return
    # Uses Application Default Credentials on Cloud Run,
    # or GOOGLE_APPLICATION_CREDENTIALS locally.
    cred = credentials.ApplicationDefault()
    _app = firebase_admin.initialize_app(cred)


def get_db() -> FirestoreClient:
    """Return a Firestore client, building it on first call."""
    global _db
    _ensure_app()
    if _db is None:
        _db = firestore.client()
    return _db


def reset_db() -> None:
    """Drop the cached Firestore client so the next get_db() rebuilds it.

    A container that hits `INVALID_ARGUMENT: Invalid database id %28default%29`
    keeps that poisoned routing for the life of the process. The client is a
    process-wide singleton shared by every get_db() call site, so it then serves
    failures on every read until the container dies. Dropping the client lets the
    next request build a clean one. The Firebase app stays, because
    initialize_app() can run only once per process.
    """
    global _db
    _db = None


def verify_firebase_id_token(id_token: str) -> dict:
    """Verify a Firebase ID token and return its decoded claims.

    Raises if the token is invalid, expired, or not issued for this project.
    Used to authenticate the end user behind the OAuth consent callback so a
    caller cannot bind an arbitrary UID to an authorization request.
    """
    _ensure_app()
    return firebase_auth.verify_id_token(id_token, app=_app)


def get_firebase_user(uid: str) -> firebase_auth.UserRecord:
    """Fetch a Firebase Auth user record by UID.

    Firebase Auth is the source of truth for a user's email/displayName, which
    the Firestore user doc can miss when it was first created by a server-side
    merge-write. Raises `UserNotFoundError` if no such user exists.
    """
    _ensure_app()
    return firebase_auth.get_user(uid, app=_app)
