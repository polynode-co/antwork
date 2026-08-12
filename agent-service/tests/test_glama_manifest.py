"""Glama fetches /.well-known/glama.json to let us claim the directory listing.

Claiming is the only way to get control over the listing's metadata and its
health/monitoring status. Without this path Glama's crawler gets a 404 and the
listing cannot be claimed.

The shape is dictated by Glama: a `$schema` pointer plus a `maintainers` array
whose email must match the Glama account exactly, or verification silently
fails. These tests pin both.
"""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_manifest_is_served_unauthenticated():
    # The crawler is anonymous; requiring auth here would defeat the purpose.
    response = client.get("/.well-known/glama.json")
    assert response.status_code == 200


def test_manifest_has_the_shape_glama_expects():
    body = client.get("/.well-known/glama.json").json()

    assert body["$schema"] == "https://glama.ai/mcp/schemas/connector.json"
    assert isinstance(body["maintainers"], list) and body["maintainers"]
    assert "@" in body["maintainers"][0]["email"]


def test_maintainer_email_is_overridable_without_a_deploy(monkeypatch):
    """The Glama account email can change; a redeploy to follow it would be silly."""
    import importlib

    monkeypatch.setenv("GLAMA_MAINTAINER_EMAIL", "someone-else@example.com")
    import app.main as main_module

    importlib.reload(main_module)
    try:
        body = TestClient(main_module.app).get("/.well-known/glama.json").json()
        assert body["maintainers"][0]["email"] == "someone-else@example.com"
    finally:
        monkeypatch.delenv("GLAMA_MAINTAINER_EMAIL", raising=False)
        importlib.reload(main_module)
