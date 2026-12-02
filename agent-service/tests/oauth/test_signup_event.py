"""The MCP-first half of the `sign_up` event.

Before this, `sign_up` only ever fired from the browser. An account that came
into existence at the OAuth token exchange — someone who connected an AI client
and never opened the web app — entered the activation funnel at step 2, with
nothing above it. The funnel's first step therefore missed every MCP-first
account.

`users/{uid}.signupEventCapturedAt` is what makes two emitters for one event
safe; these tests pin that the router respects it and that the ordering the
funnel depends on holds.
"""

from __future__ import annotations

import base64
import hashlib
from unittest.mock import MagicMock

import pytest

from app.analytics import events
from app.oauth import router


def _auth_request(verifier: str, user_id: str = "mcp-user"):
    digest = hashlib.sha256(verifier.encode()).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return {
        "client_id": "client-1",
        "redirect_uri": "https://claude.ai/callback",
        "code_challenge": challenge,
        "user_id": user_id,
        "scope": "read write",
    }


@pytest.fixture
def harness(monkeypatch):
    """Stub every collaborator of `_handle_authorization_code` but analytics."""
    verifier = "a-code-verifier-long-enough-to-be-real"

    monkeypatch.setattr(router, "consume_auth_request", lambda code: _auth_request(verifier))
    monkeypatch.setattr(router, "create_access_token", lambda *a, **k: "access-token")
    monkeypatch.setattr(router, "store_refresh_token", lambda *a, **k: None)
    monkeypatch.setattr(router, "mark_client_used", lambda cid: None)
    monkeypatch.setattr(router, "has_live_grant", lambda *a, **k: False)
    monkeypatch.setattr(router, "get_client", lambda cid: {"client_name": "Claude"})
    monkeypatch.setattr(router, "ensure_default_workspace", lambda uid: "has_workspace")
    # Stubbed like the rest, and not only for tidiness: unstubbed it builds a
    # real Firestore client, which on a dev machine without credentials hangs
    # the whole file rather than failing it.
    monkeypatch.setattr(router, "get_user_identity", lambda uid: {})

    auth_user = MagicMock()
    provider = MagicMock()
    provider.provider_id = "google.com"
    auth_user.provider_data = [provider]
    monkeypatch.setattr(router, "get_firebase_user", lambda uid: auth_user)

    captured: list[tuple] = []

    def _capture(distinct_id, event, properties=None, set_properties=None, set_once_properties=None):
        captured.append((event, properties or {}, set_properties or {}))

    monkeypatch.setattr(router.analytics, "capture", _capture)

    # The admin email request. Stubbed so no test makes a real HTTP call, and
    # recorded so the tests below can pin when it is sent.
    notified: list[tuple] = []
    monkeypatch.setattr(
        router.nextjs_client, "notify_signup", lambda uid, payload: notified.append((uid, payload))
    )
    monkeypatch.notified = notified

    body = router.TokenRequest(
        grant_type="authorization_code",
        code="the-code",
        code_verifier=verifier,
        client_id="client-1",
    )
    return body, captured, monkeypatch


class TestMcpFirstSignup:
    def test_emits_sign_up_when_the_account_was_born_here(self, harness):
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(
            router,
            "claim_signup_event",
            lambda uid, acquisition=None: {
                "email": "new@user.com",
                "displayName": "New User",
            },
        )

        router._handle_authorization_code(body)

        names = [event for event, _, _ in captured]
        assert events.SIGN_UP in names

    def test_sign_up_precedes_ai_client_connected(self, harness):
        # PostHog funnels are ordered by timestamp. Step 1 arriving after step 2
        # would drop the user from the funnel entirely.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(
            router,
            "claim_signup_event",
            lambda uid, acquisition=None: {"email": "a@b.com", "displayName": "A"},
        )

        router._handle_authorization_code(body)

        names = [event for event, _, _ in captured]
        assert names.index(events.SIGN_UP) < names.index(events.AI_CLIENT_CONNECTED)

    def test_marks_the_surface_and_attaches_an_email(self, harness):
        # An MCP-first person record carries no email until this fires, which is
        # what makes such a signup unfindable in PostHog.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(
            router,
            "claim_signup_event",
            lambda uid, acquisition=None: {"email": "a@b.com", "displayName": "A"},
        )

        router._handle_authorization_code(body)

        _, props, person = next(c for c in captured if c[0] == events.SIGN_UP)
        assert props["signup_surface"] == "mcp"
        # The AI the account was created from, on the event (#2728).
        assert props["ai_client"] == "Claude"
        assert props["method"] == "google"
        assert person["email"] == "a@b.com"

    def test_records_the_ai_client_as_the_channel(self, harness):
        # No browser session, so PostHog has no first touch for this person. The
        # channel is the AI client that created the account, which is known from
        # its OAuth registration (#3289): stored with the claim, on the event,
        # and on the person.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        claimed_with: list = []

        def claim(uid, acquisition=None):
            claimed_with.append(acquisition)
            return {"email": "a@b.com", "displayName": "A"}

        mp.setattr(router, "claim_signup_event", claim)

        router._handle_authorization_code(body)

        assert claimed_with == [{"source": "claude", "medium": "ai_client", "locale": "en"}]
        _, props, person = next(c for c in captured if c[0] == events.SIGN_UP)
        assert props["acquisition_source"] == "claude"
        assert props["acquisition_medium"] == "ai_client"
        assert person["acquisition_last_source"] == "claude"
        # PostHog's own first-touch names are left to PostHog.
        assert "source" not in props
        assert not any(k.startswith("$initial") for k in person)


class TestAcquisitionHelpers:
    @pytest.mark.parametrize(
        ("name", "expected"),
        [
            ("Claude", "claude"),
            ("ChatGPT", "chatgpt"),
            ("Claude Code (antwork)", "claude_code_antwork"),
            ("  Cursor  ", "cursor"),
            ("", None),
            (None, None),
        ],
    )
    def test_ai_client_source_matches_the_web_rule(self, name, expected):
        # Same cases as `aiClientSource` in test/unit/acquisition.test.ts.
        from app.firestore.users import ai_client_source

        assert ai_client_source(name) == expected

    def test_unknown_client_still_says_ai_client(self):
        from app.firestore.users import ai_client_acquisition

        assert ai_client_acquisition(None, "es") == {
            "source": "unknown_ai_client",
            "medium": "ai_client",
            "locale": "es",
        }


class TestNoDoubleCount:
    def test_silent_for_an_existing_web_account(self, harness):
        # `has_email` means the web app already created the profile — and
        # already fired `sign_up` from the welcome-email route.
        body, captured, mp = harness
        claim = MagicMock()
        mp.setattr(router, "ensure_user_profile", lambda uid: "has_email")
        mp.setattr(router, "claim_signup_event", claim)

        router._handle_authorization_code(body)

        assert events.SIGN_UP not in [event for event, _, _ in captured]
        claim.assert_not_called()  # not even a read on the common path

    def test_silent_when_the_latch_is_already_claimed(self, harness):
        # Belt and braces: even on the MCP-first branch, a claim that loses the
        # race must not produce an event.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: None)

        router._handle_authorization_code(body)

        assert events.SIGN_UP not in [event for event, _, _ in captured]

    def test_still_connects_the_client_when_signup_capture_is_skipped(self, harness):
        # The activation event must never depend on the signup event.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "has_email")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: None)

        result = router._handle_authorization_code(body)

        assert result["access_token"] == "access-token"
        assert events.AI_CLIENT_CONNECTED in [event for event, _, _ in captured]

    def test_the_first_access_token_lasts_an_hour_and_names_its_grant(self, harness):
        body, _captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "has_email")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: None)
        minted: list[tuple] = []
        mp.setattr(router, "create_access_token", lambda *a: minted.append(a) or "access-token")

        result = router._handle_authorization_code(body)

        assert result["expires_in"] == 3600
        assert minted[0][3] == router.grant_id(result["refresh_token"])


class TestWorkspaceProvisioning:
    def test_provisions_before_the_client_is_connected(self, harness):
        # The whole point: an MCP-first account reaches its first tool call with
        # a workspace already in place. Without this it connects successfully
        # and then every workspace-scoped tool refuses.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: None)
        calls: list[str] = []
        mp.setattr(
            router,
            "ensure_default_workspace",
            lambda uid: (calls.append(uid), "created")[1],
        )

        router._handle_authorization_code(body)

        assert calls == ["mcp-user"]
        _, props, _ = next(c for c in captured if c[0] == events.AI_CLIENT_CONNECTED)
        assert props["workspace_status"] == "created"

    def test_connects_the_client_even_when_provisioning_fails(self, harness):
        # Ordered the other way round, a Firestore blip during provisioning
        # would cost the user their connection rather than their workspace.
        body, captured, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "has_email")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: None)
        mp.setattr(router, "ensure_default_workspace", lambda uid: "error")

        result = router._handle_authorization_code(body)

        assert result["access_token"] == "access-token"
        _, props, _ = next(c for c in captured if c[0] == events.AI_CLIENT_CONNECTED)
        assert props["workspace_status"] == "error"


class TestMcpFirstSignupNotification:
    """The admin "New User Signup" email, for accounts born at the consent screen.

    The web route only sends it when it claims the signup, and since both
    surfaces share one claim, an MCP-first account was always claimed here first
    — so none of them was ever announced.
    """

    def test_requests_the_email_once_for_a_new_mcp_first_account(self, harness):
        body, _, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: {"email": "new@user.com", "displayName": "New"})

        router._handle_authorization_code(body)

        assert len(mp.notified) == 1
        uid, payload = mp.notified[0]
        assert uid == "mcp-user"
        assert payload["email"] == "new@user.com"
        assert payload["clientName"] == "Claude"
        assert payload["method"] == "google"

    def test_no_email_when_the_signup_was_already_claimed(self, harness):
        body, _, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: None)

        router._handle_authorization_code(body)

        assert mp.notified == []

    def test_a_failed_email_does_not_fail_the_token_exchange(self, harness):
        body, _, mp = harness
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: {"email": "a@b.com", "displayName": "A"})

        def _boom(uid, payload):
            raise RuntimeError("resend down")

        mp.setattr(router.nextjs_client, "notify_signup", _boom)

        result = router._handle_authorization_code(body)

        assert result["access_token"] == "access-token"


class TestMcpFirstSignupLocale:
    """The signup's `locale` comes from the user's browser at `/authorize`, not
    a hardcoded "en": a Spanish MCP-first signup got English lifecycle email."""

    def _sign_up_locale(self, harness, stored):
        body, captured, mp = harness
        verifier = body.code_verifier
        req = _auth_request(verifier)
        if stored is not None:
            req["locale"] = stored
        mp.setattr(router, "consume_auth_request", lambda code: req)
        mp.setattr(router, "ensure_user_profile", lambda uid: "backfilled")
        mp.setattr(router, "claim_signup_event", lambda uid, acquisition=None: {"email": "a@b.com", "displayName": "A"})
        router._handle_authorization_code(body)
        _, _, person = next(c for c in captured if c[0] == events.SIGN_UP)
        return person["locale"]

    def test_uses_the_locale_stored_at_authorize(self, harness):
        assert self._sign_up_locale(harness, "es") == "es"

    def test_falls_back_to_en_when_absent(self, harness):
        assert self._sign_up_locale(harness, None) == "en"

    def test_unsupported_stored_locale_is_en(self, harness):
        assert self._sign_up_locale(harness, "fr") == "en"


class TestRequestLocale:
    def test_ui_locales_wins(self):
        assert router._request_locale("es-CO en", "en-US,en;q=0.9") == "es"
        assert router._request_locale("fr en", "es") == "en"

    def test_accept_language_by_weight(self):
        assert router._request_locale("", "es-CO,es;q=0.9,en;q=0.8") == "es"
        assert router._request_locale(None, "fr-FR,en;q=0.5,es;q=0.7") == "es"
        assert router._request_locale("", "en-GB,es;q=0.9") == "en"

    def test_default_is_en(self):
        assert router._request_locale("", "") == "en"
        assert router._request_locale(None, None) == "en"
        assert router._request_locale("fr", "de,fr;q=0.8") == "en"
        assert router._request_locale("", "es;q=0") == "en"
        assert router._request_locale("", "es;q=bogus,en") == "en"


async def test_authorize_stores_the_browser_locale(monkeypatch):
    stored: dict = {}

    def _create(**kwargs):
        stored.update(kwargs)
        from datetime import datetime, timezone

        return datetime(2026, 11, 18, tzinfo=timezone.utc)

    monkeypatch.setattr(router, "create_auth_request", _create)
    monkeypatch.setattr(
        router, "get_client", lambda cid: {"redirect_uris": ["https://client.example/cb"], "client_name": "Claude"}
    )
    await router.oauth_authorize(
        client_id="c1",
        redirect_uri="https://client.example/cb",
        code_challenge="x" * 43,
        accept_language="es-ES,es;q=0.9",
    )
    assert stored["locale"] == "es"

    # Called directly (as the other tests do) the Header default is not a string.
    await router.oauth_authorize(client_id="c1", redirect_uri="https://client.example/cb", code_challenge="x" * 43)
    assert stored["locale"] == "en"
