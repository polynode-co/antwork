"""Firebase Admin initialization and Firestore client singleton."""

import os

import firebase_admin
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials, firestore
from google.cloud.firestore import Client as FirestoreClient

from app.config import GOOGLE_CLOUD_PROJECT

_app: firebase_admin.App | None = None
_db: FirestoreClient | None = None


class _EmulatorCredential(credentials.Base):
    """Anonymous credentials for the Firestore emulator, which checks none.

    A fresh clone on `dev:emu` or Docker Compose has no Application Default
    Credentials, and `firestore.client()` loads the app's credential even when
    it talks to the emulator: every Firestore call then failed with
    "default credentials were not found" (an MCP client could not register).
    """

    def get_credential(self):
        from google.auth.credentials import AnonymousCredentials

        return AnonymousCredentials()


def _ensure_app() -> None:
    """Initialise the Firebase app, pinned to the project we were configured for.

    The credential is Application Default: the runtime service account on Cloud
    Run, `gcloud auth application-default login` locally.

    The PROJECT, though, is taken from `GOOGLE_CLOUD_PROJECT` when we have it,
    and that is the whole point of this function. `initialize_app(cred)` with no
    options resolves the project from the credential — so locally it followed
    whatever the developer's gcloud happened to point at, silently. Someone
    running `gcloud auth application-default login` for a different repo
    repointed this service at that repo's project without touching a line of
    Antwork: registration then died with "Cloud Firestore API has not been used
    in project <another-project>", and an MCP client trying to connect saw
    only "Couldn't connect to the server."

    That was the loud version, and it was luck. A gcloud pointed at
    `antwork-app-prd-01` would have connected happily and read and written
    PRODUCTION from a laptop, with no error to notice.

    An empty `GOOGLE_CLOUD_PROJECT` falls through to the old behaviour rather
    than guessing a project name. On Cloud Run that is still correct — ADC there
    resolves to the project the service runs in — so this can only ever narrow
    the target, never move it somewhere new. See the note in `config.py` for why
    the value no longer carries a hardcoded default.
    """
    global _app
    if _app is not None:
        return
    cred = (
        _EmulatorCredential()
        if os.environ.get("FIRESTORE_EMULATOR_HOST")
        else credentials.ApplicationDefault()
    )
    options = {"projectId": GOOGLE_CLOUD_PROJECT} if GOOGLE_CLOUD_PROJECT else None
    _app = firebase_admin.initialize_app(cred, options)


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

    Raises if the token is invalid, expired, not issued for this project, its
    session was revoked ("Sign out everywhere", a disabled account), or its
    email is not verified.
    Used to authenticate the end user behind the OAuth consent callback so a
    caller cannot bind an arbitrary UID to an authorization request. The
    revocation check costs a call to Firebase Auth, and belongs here: approving
    a consent creates a new AI connection, which a browser that was signed out
    elsewhere must not be able to do in the hour its ID token still verifies.
    """
    _ensure_app()
    decoded = firebase_auth.verify_id_token(id_token, app=_app, check_revoked=True)
    # Refuse an unverified email. The web UI only produces verified sign-ins
    # (Google, magic link); an unverified token comes from an email+password
    # account made through Firebase's REST API, for an address nobody proved.
    if decoded.get("email_verified") is not True:
        raise ValueError("email not verified")
    return decoded


def get_firebase_user(uid: str) -> firebase_auth.UserRecord:
    """Fetch a Firebase Auth user record by UID.

    Firebase Auth is the source of truth for a user's email/displayName, which
    the Firestore user doc can miss when it was first created by a server-side
    merge-write. Raises `UserNotFoundError` if no such user exists.
    """
    _ensure_app()
    return firebase_auth.get_user(uid, app=_app)
