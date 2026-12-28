"""MCP `update_profile`: a connected account's profile (#261).

The tool is transport: it maps its snake_case fields to the engine's, asks
for the send scope only when something changes, and relays the internal
`account-profile` route's answer or refusal (`src/lib/profiles/`).
"""

from __future__ import annotations

import pytest
from mcp import MCPError

from app.mcp import context, nextjs_client, server
from app.mcp.missing_capability_answers import answer_for


@pytest.fixture
def calls(monkeypatch):
    sent: list[dict] = []

    async def resolve(_w=None, *_a):
        return "ws1"

    def fake(workspace_id, *, actor_id, account_id, change=None):
        sent.append({"wid": workspace_id, "actor": actor_id, "account": account_id, "change": change})
        return {
            "ok": True,
            "accountId": account_id,
            "platform": "youtube",
            "profile": {"displayName": "Channel", "bio": "Old"},
            "editable": ["bio", "banner"],
            "editElsewhere": "YouTube Studio (Customization, Profile)",
            **({"changed": ["bio"]} if change else {}),
        }

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)
    monkeypatch.setattr(nextjs_client, "account_profile", fake)
    context.set_user_context("u1", ["read", "write", "publish"])
    return sent


async def test_with_only_an_account_it_reads(calls):
    out = await server.update_profile(account_id="acc1")
    assert out["editable"] == ["bio", "banner"] and "ok" not in out
    assert calls == [{"wid": "ws1", "actor": "u1", "account": "acc1", "change": None}]


async def test_fields_map_to_the_engine(calls):
    out = await server.update_profile(account_id="acc1", bio="New bio", banner_url="https://cdn.example.com/b.png")
    assert out["changed"] == ["bio"]
    assert calls[0]["change"] == {"bio": "New bio", "bannerUrl": "https://cdn.example.com/b.png"}


async def test_a_change_needs_the_send_scope_and_a_read_does_not(calls):
    context.set_user_context("u1", ["read"])
    assert (await server.update_profile(account_id="acc1"))["platform"] == "youtube"
    with pytest.raises(MCPError):
        await server.update_profile(account_id="acc1", display_name="New name")
    assert len(calls) == 1


async def test_no_account_is_refused_before_anything_is_sent(calls):
    out = await server.update_profile(account_id="  ")
    assert out["error"] == "invalid_arguments"
    assert calls == []


@pytest.mark.parametrize(
    "payload",
    [
        {"error": "profile_field_unsupported", "message": "X does not let Antwork change bio.", "fields": ["bio"], "editable": []},
        {"error": "profile_unsupported", "message": "Antwork does not read or change Instagram profiles."},
        {"error": "approval_required", "message": "This workspace holds everything that goes out for approval."},
    ],
)
async def test_refusals_are_relayed_with_their_code(monkeypatch, calls, payload):
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal(payload)

    monkeypatch.setattr(nextjs_client, "account_profile", refuse)
    out = await server.update_profile(account_id="acc1", bio="x")
    assert out == payload


async def test_a_timeout_is_retryable(monkeypatch, calls):
    def slow(*_a, **_k):
        raise nextjs_client.InternalServerError("timed out", 504)

    monkeypatch.setattr(nextjs_client, "account_profile", slow)
    out = await server.update_profile(account_id="acc1")
    assert out["error"] == "temporarily_unavailable"


def test_find_other_options_names_the_tool_and_the_networks_own_app():
    text = answer_for("Change my Instagram bio and profile picture")
    assert "update_profile" in text and "network's app" in text
