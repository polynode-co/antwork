"""Guards that analytics can never break the request that triggered it.

`app.analytics` sits on the OAuth token-exchange path and inside MCP tools. A
raise from here would fail a user's connection or their draft, which is a far
worse outcome than a missing event — so the contract is: no key means silence,
and no failure ever propagates.

Local runs and CI have no POSTHOG_API_KEY, so the no-op path is also the one
every developer hits.
"""

from __future__ import annotations

import asyncio

import pytest

from app import analytics


@pytest.fixture(autouse=True)
def _reset():
    analytics.reset_for_tests()
    yield
    analytics.reset_for_tests()


def test_no_op_without_api_key(monkeypatch):
    monkeypatch.delenv("POSTHOG_API_KEY", raising=False)

    # Must not raise, and must not build a client.
    analytics.capture("uid-1", "ai_client_connected", {"client_name": "claude"})
    assert analytics._get_client() is None


def test_no_op_without_distinct_id(monkeypatch):
    """An anonymous server event is worse than none — it cannot be joined."""
    monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
    sent: list = []
    monkeypatch.setattr(
        analytics,
        "_get_client",
        lambda: type("C", (), {"capture": lambda self, **kw: sent.append(kw)})(),
    )

    analytics.capture("", "ai_client_connected")
    assert sent == []


def test_capture_never_raises_when_the_client_fails(monkeypatch):
    monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")

    class Exploding:
        def capture(self, **_kw):
            raise RuntimeError("posthog is down")

    monkeypatch.setattr(analytics, "_get_client", lambda: Exploding())

    # The whole point: a dead analytics backend must not fail a token exchange.
    analytics.capture("uid-1", "ai_client_connected")


def test_capture_stamps_env_and_surface(monkeypatch):
    monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
    monkeypatch.setenv("APP_ENV", "dev")
    sent: list = []
    monkeypatch.setattr(
        analytics,
        "_get_client",
        lambda: type("C", (), {"capture": lambda self, **kw: sent.append(kw)})(),
    )

    analytics.capture(
        "uid-1",
        "post_created",
        {"via": "mcp"},
        set_properties={"mcp_connected": True},
        set_once_properties={"first_post_at": "2026-08-02T00:00:00+00:00"},
    )

    assert len(sent) == 1
    props = sent[0]["properties"]
    assert sent[0]["distinct_id"] == "uid-1"
    # Every funnel query splits on these two, so they must always be present.
    assert props["app_env"] == "dev"
    assert props["surface"] == "mcp"
    assert props["via"] == "mcp"
    assert props["$set"] == {"mcp_connected": True}
    assert props["$set_once"] == {"first_post_at": "2026-08-02T00:00:00+00:00"}


def test_capture_async_does_not_block_the_event_loop(monkeypatch):
    """MCP tools are coroutines; a sync HTTP send there would stall the loop."""
    monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
    sent: list = []
    monkeypatch.setattr(
        analytics,
        "_get_client",
        lambda: type("C", (), {"capture": lambda self, **kw: sent.append(kw)})(),
    )

    asyncio.run(analytics.capture_async("uid-1", "post_created", {"via": "mcp"}))
    assert len(sent) == 1
    assert sent[0]["event"] == "post_created"
