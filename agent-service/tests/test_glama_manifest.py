"""Glama fetches /.well-known/glama.json to let us claim the directory listing.

Claiming is the only way to get control over the listing's metadata and its
health/monitoring status. Without this path Glama's crawler gets a 404 and the
listing cannot be claimed.

The shape is dictated by Glama: a `$schema` pointer plus a `maintainers` array
whose email must match the Glama account exactly, or verification silently
fails. The address comes only from `GLAMA_MAINTAINER_EMAIL` (set on the prd
agent service by the infrastructure repo): the code carries no real address, so a
fork or a local run serves a 404 instead of claiming our listing. These tests
pin both.
"""

import importlib

import pytest
from fastapi.testclient import TestClient

import app.main as main_module

client = TestClient(main_module.app)


@pytest.fixture
def maintainer(monkeypatch):
    monkeypatch.setattr(main_module, "GLAMA_MAINTAINER_EMAIL", "maintainer@example.com")


def test_manifest_is_served_unauthenticated(maintainer):
    # The crawler is anonymous; requiring auth here would defeat the purpose.
    response = client.get("/.well-known/glama.json")
    assert response.status_code == 200


def test_manifest_has_the_shape_glama_expects(maintainer):
    body = client.get("/.well-known/glama.json").json()

    assert body["$schema"] == "https://glama.ai/mcp/schemas/connector.json"
    assert body["maintainers"] == [{"email": "maintainer@example.com"}]


def test_without_the_variable_there_is_no_manifest(monkeypatch):
    """No default address: an unset variable must not claim anyone's listing."""
    monkeypatch.setattr(main_module, "GLAMA_MAINTAINER_EMAIL", "")
    assert client.get("/.well-known/glama.json").status_code == 404


def test_maintainer_email_comes_from_the_environment(monkeypatch):
    """The Glama account email can change; a redeploy of the code to follow it would be silly."""
    monkeypatch.setenv("GLAMA_MAINTAINER_EMAIL", " someone-else@example.com ")
    importlib.reload(main_module)
    try:
        body = TestClient(main_module.app).get("/.well-known/glama.json").json()
        assert body["maintainers"][0]["email"] == "someone-else@example.com"
    finally:
        monkeypatch.delenv("GLAMA_MAINTAINER_EMAIL", raising=False)
        importlib.reload(main_module)
