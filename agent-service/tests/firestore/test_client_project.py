"""Which GCP project the Firestore client talks to.

This is the one setting where being wrong is silent and expensive. Before
`_ensure_app` passed `projectId`, the project came from whatever credential
Application Default resolved — so a developer running
`gcloud auth application-default login` for an unrelated repo repointed the
local agent-service at that repo's project without touching Antwork at all.
It surfaced as a 500 on `/oauth/register` and "Couldn't connect to the server"
in the MCP client. The dangerous version of the same bug is a gcloud pointed at
prd, which would have connected fine and read and written production.
"""

from __future__ import annotations

import importlib
from unittest.mock import MagicMock, patch

import pytest


@pytest.fixture(autouse=True)
def _reset_module_state(monkeypatch):
    """Each test gets a fresh module: `_app` is a process-wide singleton."""
    from app.firestore import client as client_mod

    monkeypatch.delenv("FIRESTORE_EMULATOR_HOST", raising=False)

    client_mod._app = None
    client_mod._db = None
    yield
    client_mod._app = None
    client_mod._db = None


def test_config_carries_no_hardcoded_project(monkeypatch):
    """An unset env must NOT resolve to a real project name.

    `config.GOOGLE_CLOUD_PROJECT` used to default to `antwork-app-dev-01`. That
    was inert only because nothing read it. Now that `_ensure_app` does, a
    hardcoded default is the worst failure available: a prd container that lost
    the env var would silently read and write the DEV database. Empty means
    "fall through to ADC", which on Cloud Run is always the right project.
    """
    monkeypatch.delenv("GOOGLE_CLOUD_PROJECT", raising=False)
    monkeypatch.delenv("NEXT_PUBLIC_PROJECT_ID", raising=False)

    from app import config

    reloaded = importlib.reload(config)
    try:
        assert reloaded.GOOGLE_CLOUD_PROJECT == ""
    finally:
        # Leave the module as the rest of the suite expects to find it.
        importlib.reload(config)


def test_app_is_pinned_to_the_configured_project():
    from app.firestore import client as client_mod

    with (
        patch.object(client_mod, "GOOGLE_CLOUD_PROJECT", "antwork-app-dev-01"),
        patch.object(client_mod.credentials, "ApplicationDefault") as cred,
        patch.object(client_mod.firebase_admin, "initialize_app") as init,
    ):
        client_mod._ensure_app()

    init.assert_called_once_with(cred.return_value, {"projectId": "antwork-app-dev-01"})


def test_empty_project_falls_through_to_adc():
    """Not a guess, and not a crash — the old behaviour, unchanged.

    This is what keeps the change incapable of MOVING the target: with no
    configured project it does exactly what it did before, and on Cloud Run
    that already resolves to the project the service runs in.
    """
    from app.firestore import client as client_mod

    with (
        patch.object(client_mod, "GOOGLE_CLOUD_PROJECT", ""),
        patch.object(client_mod.credentials, "ApplicationDefault") as cred,
        patch.object(client_mod.firebase_admin, "initialize_app") as init,
    ):
        client_mod._ensure_app()

    init.assert_called_once_with(cred.return_value, None)


def test_app_is_built_once():
    """`initialize_app` raises if called twice for the same app name."""
    from app.firestore import client as client_mod

    with (
        patch.object(client_mod, "GOOGLE_CLOUD_PROJECT", "antwork-app-dev-01"),
        patch.object(client_mod.credentials, "ApplicationDefault"),
        patch.object(client_mod.firebase_admin, "initialize_app", return_value=MagicMock()) as init,
    ):
        client_mod._ensure_app()
        client_mod._ensure_app()

    assert init.call_count == 1


def test_emulator_needs_no_application_default_credentials(monkeypatch):
    """A fresh clone on the emulators has no ADC, and must not need any.

    `firestore.client()` loads the app's credential even against the emulator,
    so ApplicationDefault there failed every Firestore call (first seen as a
    500 on `/oauth/register` when the CLI tried to sign in).
    """
    from google.auth.credentials import AnonymousCredentials

    from app.firestore import client as client_mod

    monkeypatch.setenv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8637")
    with (
        patch.object(client_mod, "GOOGLE_CLOUD_PROJECT", "demo-antwork"),
        patch.object(client_mod.credentials, "ApplicationDefault") as adc,
        patch.object(client_mod.firebase_admin, "initialize_app") as init,
    ):
        client_mod._ensure_app()

    adc.assert_not_called()
    cred, options = init.call_args.args
    assert isinstance(cred.get_credential(), AnonymousCredentials)
    assert options == {"projectId": "demo-antwork"}
