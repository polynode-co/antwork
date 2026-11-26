"""An account's own posting rules and posting slots over MCP (2026-10-30).

- `update_workspace(account_posting=...)` writes them through Next.js.
- `schedule_post(scheduled_for="next_slot")`: Next resolves the slot; a batch
  goes one post at a time so each takes the slot the last one left free.
"""

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws1"
ACTOR = "u1"


@pytest.fixture(autouse=True)
def _ctx(monkeypatch):
    context.set_user_context(ACTOR, ["read", "write", "publish"])

    async def _wid(_workspace_id=None):
        return WID

    monkeypatch.setattr(server, "_resolve_wid", _wid)

    async def _stamp(payload, _wid):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", _stamp)


async def test_account_posting_alone_writes_each_account_and_skips_the_workspace(monkeypatch):
    seen = []
    monkeypatch.setattr(
        nextjs_client, "account_posting",
        lambda wid, *, actor_id, account_id, posting: seen.append((wid, actor_id, account_id, posting))
        or {"accountId": account_id, "platform": "x", "posting": posting},
    )
    monkeypatch.setattr(server, "_update_workspace_via_next", lambda *_a, **_k: pytest.fail("no workspace fields"))
    result = await server.update_workspace_tool(account_posting={"acc1": {"maxPostsPerDay": 4}})
    assert seen == [(WID, ACTOR, "acc1", {"maxPostsPerDay": 4})]
    assert result["success"] is True
    assert result["accountPosting"] == [{"accountId": "acc1", "platform": "x", "posting": {"maxPostsPerDay": 4}}]


async def test_null_for_an_account_removes_its_rules_and_a_dict_still_saves(monkeypatch):
    """#3144: the description said null removes rules, and the argument's type refused it."""
    # Through the tool's own argument model, where the validation error came from.
    tool = server.mcp._tool_manager.get_tool("update_workspace")
    args = tool.fn_metadata.arg_model.model_validate({"account_posting": {"acc1": None, "acc2": {"minGapMinutes": 30}}})
    assert args.account_posting == {"acc1": None, "acc2": {"minGapMinutes": 30}}

    seen = []
    monkeypatch.setattr(
        nextjs_client, "account_posting",
        lambda wid, *, actor_id, account_id, posting: seen.append((account_id, posting))
        or {"accountId": account_id, "platform": "x", "posting": posting},
    )
    result = await server.update_workspace_tool(account_posting=args.account_posting)
    # None goes to Next.js as it is: `validatePostingPatch` reads it as "remove every rule".
    assert seen == [("acc1", None), ("acc2", {"minGapMinutes": 30})]
    assert result["success"] is True
    assert result["accountPosting"][0] == {"accountId": "acc1", "platform": "x", "posting": None}


def test_the_client_sends_null_posting_to_next(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, **_k: sent.append(payload) or {})
    nextjs_client.account_posting(WID, actor_id=ACTOR, account_id="acc1", posting=None)
    assert sent == [{"actorId": ACTOR, "accountId": "acc1", "posting": None}]


async def test_a_refused_account_setting_is_reported_with_its_code(monkeypatch):
    def refuse(*_a, account_id, **_k):
        raise nextjs_client.InternalRefusal({"error": "invalid_posting_settings", "message": "maxPostsPerDay can be at most 15"})

    monkeypatch.setattr(nextjs_client, "account_posting", refuse)
    result = await server.update_workspace_tool(account_posting={"acc1": {"maxPostsPerDay": 99}})
    assert result["accountPosting"][0]["error"] == "invalid_posting_settings"
    assert result["success"] is False


async def test_next_slot_batch_goes_one_post_at_a_time_and_names_each_slot(monkeypatch):
    posts = [{"id": "p1", "platform": "x"}, {"id": "p2", "platform": "x"}]

    async def targets(_wid, _ids, _campaign):
        return posts, []

    monkeypatch.setattr(server, "_resolve_campaign_targets", targets)
    order = []
    slots = iter(["2026-11-02T08:00:00+00:00", "2026-11-03T08:00:00+00:00"])

    async def queue(_wid, post_id, scheduled_for, _settings):
        order.append((post_id, scheduled_for))
        at = next(slots)
        return {"success": True, "postId": post_id, "scheduledFor": at, "slot": {"day": 1, "time": "09:00", "at": at}}

    monkeypatch.setattr(server, "_queue_schedule", queue)
    result = await server.schedule_post(scheduled_for="next_slot", post_ids=["p1", "p2"])
    assert order == [("p1", "next_slot"), ("p2", "next_slot")]
    assert [p["scheduledFor"] for p in result["posts"]] == ["2026-11-02T08:00:00+00:00", "2026-11-03T08:00:00+00:00"]
    assert all(p["slot"]["time"] == "09:00" for p in result["posts"])
    assert result["scheduledCount"] == 2


def test_a_cadence_is_slots_not_a_limit():
    """#3464: assistants saved "three a day" as maxPostsPerDay, which then refused the user's own posts."""
    tools = server.mcp._tool_manager
    schedule = " ".join((tools.get_tool("schedule_post").description or "").split())
    assert "is the account's posting `slots`" in schedule
    assert "it is not a limit" in schedule

    update = " ".join((tools.get_tool("update_workspace").description or "").split())
    assert "A cadence (\"3 a day\", \"at 12:00 and 19:00\") is `slots`" in update
    assert "maxPostsPerDay and minGapMinutes only for a maximum or minimum gap the user states" in update
    assert "rolling 24 hours, not a calendar day" in update
    assert "publish-now included" in update
    assert "blocks a moved or extra post" in update


async def test_no_posting_slots_is_an_expected_refusal():
    from app.analytics import mcp_results

    for code in ("account_limit_reached", "no_posting_slots", "no_free_slot"):
        assert code in mcp_results._EXPECTED_CODES


def test_similar_recent_rides_on_draft_and_update_results():
    assert "similarRecent" in server._DRAFT_ROW_KEYS
    assert "similarRecent" in server._UPDATE_NOTICE_KEYS
    assert "similarRecent" in server._POSTS_ROW_KEYS
