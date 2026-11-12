"""`_billing_url`: the one place the agent builds a plan link (Next.js's `billingUrl` twin)."""

from unittest.mock import patch

from app.mcp import server


def _url(*args, **kwargs):
    with patch("app.config.NEXTJS_PUBLIC_URL", "https://app.example/"):
        return server._billing_url(*args, **kwargs)


def test_with_a_workspace_it_opens_the_billing_section():
    assert _url("mcp_analytics", "ws1", "pro", "analytics") == (
        "https://app.example/workspace/ws1/settings?section=billing&plan=pro&reason=analytics&ref=mcp_analytics"
    )


def test_without_a_workspace_it_is_billing_which_redirects():
    assert _url("mcp_storage", reason="storage_limit") == (
        "https://app.example/billing?reason=storage_limit&ref=mcp_storage"
    )
    assert _url() == "https://app.example/billing?ref=mcp_quota"


def test_the_workspace_id_is_escaped():
    assert "/workspace/a%2Fb/settings?" in _url("x", "a/b")


def test_storage_refusal_falls_back_to_the_workspace_link():
    result = server._storage_refusal("ws9", {"error": "storage_limit_reached", "message": "Full"})
    assert "/workspace/ws9/settings?section=billing&reason=storage_limit&ref=mcp_storage" in result["upgradeUrl"]
    assert result["libraryUrl"].endswith("/workspace/ws9/media")
