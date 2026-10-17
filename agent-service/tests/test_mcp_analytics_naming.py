"""Guards the two defects found by reading real dev events on 2026-08-02.

One Claude.ai connection produced:
  - three `initialize` handshakes 4 seconds apart, named "Anthropic/Toolbox",
    "Anthropic/ClaudeAI" and "claude-ai"
  - an OAuth registration named "Claude"

So `mcp_session_started` counted one connection three times, and `client_name`
meant the registration name on some events and a handshake name on others —
which fragments any per-client breakdown, and picked a *different* handshake
name depending on which one landed in the cache last.

Neither failure raises. Both just produce quietly wrong numbers, which is why
they need tests rather than care.
"""

from __future__ import annotations

import pytest

from app import main
from app.analytics import events


class TestEventNames:
    """PostHog owns a chunk of the `mcp_*` namespace; we have to stay out of it.

    `mcp_tool_called` was silently absorbed into PostHog's built-in MCP taxonomy
    (they ship `$mcp_tool_call` as "the canonical replacement for the legacy
    `mcp_tool_call`"). Our events kept arriving and stayed queryable, but the UI
    filed them under PostHog's schema and labelled them "MCP tool called —
    in-tree (legacy)". Nothing errored; the event just stopped being ours.
    """

    # Names PostHog defines itself, canonical and legacy. Colliding with any of
    # these hands our event to their taxonomy.
    POSTHOG_RESERVED = {
        "mcp_tool_call",
        "mcp_tool_called",
        "mcp_initialize",
        "mcp_tools_list",
        "mcp_prompts_list",
        "mcp_resources_list",
    }

    def test_no_event_collides_with_posthog_mcp_taxonomy(self):
        ours = {
            v for k, v in vars(events).items()
            if k.isupper() and isinstance(v, str)
        }
        assert ours & self.POSTHOG_RESERVED == set()

    def test_no_event_uses_a_reserved_dollar_prefix(self):
        """`$`-prefixed names are PostHog's own namespace, always."""
        for k, v in vars(events).items():
            if k.isupper() and isinstance(v, str):
                assert not v.startswith("$"), f"{k} would shadow a PostHog internal event"

    def test_tool_usage_is_one_event_not_one_per_tool(self):
        """The tool name is a property. 39 tools must not mean 39 event names.

        A name per tool means every tool added later is silently absent from
        every existing insight, and "total tool calls" becomes an enumeration
        that goes stale on the next release.
        """
        from app.analytics import mcp_sdk

        assert mcp_sdk.TOOL_CALL_EVENT == "$mcp_tool_call"
        assert not any(
            isinstance(v, str) and v.startswith("mcp_tool")
            for k, v in vars(events).items()
            if k.isupper()
        )


@pytest.fixture(autouse=True)
def _clear_caches():
    main._OAUTH_CLIENT_NAME_CACHE.clear()
    main._SESSION_STARTED_SEEN.clear()
    yield
    main._OAUTH_CLIENT_NAME_CACHE.clear()
    main._SESSION_STARTED_SEEN.clear()


class TestCanonicalClientName:
    def test_uses_the_oauth_registration_name(self, monkeypatch):
        monkeypatch.setattr(main, "get_client", lambda cid: {"client_name": "Claude"})
        assert main._canonical_client_name("mcp_abc") == "Claude"

    def test_is_not_the_mcp_handshake_name(self, monkeypatch):
        """The exact fragmentation seen in dev."""
        monkeypatch.setattr(main, "get_client", lambda cid: {"client_name": "Claude"})
        # Whatever the handshake said, analytics must report the registration.
        main._CLIENT_NAME_CACHE["mcp_abc"] = "Anthropic/Toolbox"
        assert main._canonical_client_name("mcp_abc") == "Claude"

    def test_memoizes_so_the_hot_path_does_one_lookup(self, monkeypatch):
        calls = []
        monkeypatch.setattr(
            main, "get_client", lambda cid: calls.append(cid) or {"client_name": "Claude"}
        )
        for _ in range(5):
            main._canonical_client_name("mcp_abc")
        assert len(calls) == 1

    def test_does_not_cache_a_lookup_failure(self, monkeypatch):
        """A transient Firestore error must not pin "Unknown" for the pod's life."""
        state = {"fail": True}

        def flaky(cid):
            if state["fail"]:
                raise RuntimeError("firestore unavailable")
            return {"client_name": "Claude"}

        monkeypatch.setattr(main, "get_client", flaky)
        assert main._canonical_client_name("mcp_abc") == "Unknown"
        state["fail"] = False
        assert main._canonical_client_name("mcp_abc") == "Claude"

    def test_missing_client_is_unknown_not_a_crash(self, monkeypatch):
        monkeypatch.setattr(main, "get_client", lambda cid: None)
        assert main._canonical_client_name("mcp_gone") == "Unknown"


class TestSessionStartedDedup:
    def test_collapses_a_handshake_burst_to_one(self):
        # Three handshakes, one connection — the dev observation.
        emitted = [main._should_emit_session_started("uid-1", "mcp_abc") for _ in range(3)]
        assert emitted == [True, False, False]

    def test_separate_users_are_not_deduped_against_each_other(self):
        assert main._should_emit_session_started("uid-1", "mcp_abc") is True
        assert main._should_emit_session_started("uid-2", "mcp_abc") is True

    def test_separate_clients_for_one_user_both_count(self):
        """Connecting a second AI host is a real second session, not a dupe."""
        assert main._should_emit_session_started("uid-1", "mcp_abc") is True
        assert main._should_emit_session_started("uid-1", "mcp_xyz") is True

    def test_emits_again_after_the_window(self, monkeypatch):
        assert main._should_emit_session_started("uid-1", "mcp_abc") is True

        real = main.time.monotonic()
        monkeypatch.setattr(
            main.time, "monotonic", lambda: real + main._SESSION_DEDUP_WINDOW_SECONDS + 1
        )
        assert main._should_emit_session_started("uid-1", "mcp_abc") is True

    def test_prunes_so_the_map_cannot_grow_without_bound(self, monkeypatch):
        real = main.time.monotonic()
        for i in range(1001):
            main._should_emit_session_started(f"uid-{i}", "mcp_abc")
        # Advance past the window, then trip the prune threshold again.
        monkeypatch.setattr(
            main.time, "monotonic", lambda: real + main._SESSION_DEDUP_WINDOW_SECONDS + 1
        )
        main._should_emit_session_started("uid-new", "mcp_abc")
        assert len(main._SESSION_STARTED_SEEN) < 1001
