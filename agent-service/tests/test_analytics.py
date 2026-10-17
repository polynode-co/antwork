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
from app.analytics import internal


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


def test_client_is_built_in_sync_mode(monkeypatch):
    """`sync_mode=True` is load-bearing on Cloud Run, and was unasserted.

    Every other test here monkeypatches `_get_client` wholesale, so nothing
    exercised the real constructor. Cloud Run stops giving an instance CPU the
    moment a response is written, so a queued event is routinely never
    delivered — and because there is no `flush()` or `shutdown()` anywhere in
    this service (correctly, given sync mode), flipping this flag off would
    silently drop events with nothing to fall back on.
    """
    monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
    captured: dict = {}

    class FakePosthog:
        def __init__(self, **kwargs):
            captured.update(kwargs)

    import posthog

    monkeypatch.setattr(posthog, "Posthog", FakePosthog)
    analytics.reset_for_tests()

    assert analytics._get_client() is not None
    assert captured["sync_mode"] is True
    # `$release` ties an issue to the deploy that introduced it.
    assert "$release" in captured["super_properties"]
    # Without these, frames resolve to site-packages and an issue's title names
    # a library rather than the file to fix.
    assert captured["in_app_modules"] == ["app"]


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
    # Every funnel query splits on surface, so it must always be present. No
    # app_env: dev and prd are separate PostHog projects.
    assert "app_env" not in props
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


class TestInternalTagging:
    """Server events bypass the browser opt-out entirely, so they must self-tag.

    `posthog.opt_out_capturing()` flips a flag inside the visitor's own SDK.
    This service runs a different client that never sees it, which is how prd
    accrued `mcp_session_started` events attributed to an internal account
    within hours of MCP capture shipping.
    """

    def test_tags_internal_accounts_rather_than_dropping(self, monkeypatch):
        monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
        sent: list = []
        monkeypatch.setattr(
            analytics,
            "_get_client",
            lambda: type("C", (), {"capture": lambda self, **kw: sent.append(kw)})(),
        )
        monkeypatch.setattr(analytics, "is_internal_user", lambda uid: True)

        analytics.capture("uid-internal", "mcp_session_started")

        # Dropping would make prd unverifiable for the only person who can
        # verify it. The event must still arrive, marked.
        assert len(sent) == 1
        assert sent[0]["properties"]["is_internal"] is True

    def test_external_users_are_tagged_false_not_left_absent(self, monkeypatch):
        """Absent != false. A missing property cannot be filtered on."""
        monkeypatch.setenv("POSTHOG_API_KEY", "phc_test")
        sent: list = []
        monkeypatch.setattr(
            analytics,
            "_get_client",
            lambda: type("C", (), {"capture": lambda self, **kw: sent.append(kw)})(),
        )
        monkeypatch.setattr(analytics, "is_internal_user", lambda uid: False)

        analytics.capture("uid-customer", "post_created")
        assert sent[0]["properties"]["is_internal"] is False


class TestInternalEmailRule:
    """Mirrors src/lib/internal-accounts.ts. Drift between them is silent."""

    def test_matches_the_company_domain(self):
        assert internal.is_internal_email("tester-1@example.com")
        assert internal.is_internal_email("reviewer@polynode.co")

    def test_matches_the_listed_personal_addresses(self):
        assert internal.is_internal_email("iker.gonzalez@antwork.io")
        assert internal.is_internal_email("internal-3@example.com")

    def test_is_case_and_whitespace_insensitive(self):
        assert internal.is_internal_email("  tester-1@example.com ")

    def test_rejects_customers_and_non_strings(self):
        assert not internal.is_internal_email("someone@gmail.com")
        assert not internal.is_internal_email(None)
        assert not internal.is_internal_email("")
        # A lookalike domain must not match.
        assert not internal.is_internal_email("me@notpolynode.com")

    def test_lookup_failure_is_not_cached(self, monkeypatch):
        """A transient Firestore error must not pin a user as external."""
        internal.reset_for_tests()
        monkeypatch.setattr(
            internal, "is_internal_email", lambda e: (_ for _ in ()).throw(RuntimeError("boom"))
        )
        assert internal.is_internal_user("uid-1") is False
        assert "uid-1" not in internal._INTERNAL_BY_UID
