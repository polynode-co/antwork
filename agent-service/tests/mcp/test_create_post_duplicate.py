"""create_post answers the existing post instead of writing an identical copy.

Agents called create_post, read `similarRecent`, then deleted the new draft as
"the duplicate", some after a retry wrote it twice. The
`drafts` route (`refuseDuplicates` in `createPosts`) now answers a `duplicate`
row for an unsent post of the account with the same text and media.
"""

from __future__ import annotations

from app.analytics import mcp_results
from app.mcp import nextjs_client, server


def _route(monkeypatch, rows_for):
    sent: list[dict] = []

    def create_drafts(wid, specs, **kwargs):
        sent.append({"specs": specs, **kwargs})
        return {"createdCount": sum(1 for r in rows_for(specs) if r["status"] == "created"), "posts": rows_for(specs)}

    async def resolve(_w=None):
        return "ws1"

    async def stamp(payload, wid, **_):
        return {**payload, "stamped": wid}

    monkeypatch.setattr(nextjs_client, "create_drafts", create_drafts)
    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    return sent


def _duplicate(account_id: str, post_id: str, text: str) -> dict:
    return {
        "status": "duplicate", "postId": post_id, "duplicateOf": post_id, "existingStatus": "scheduled",
        "existingAt": "2026-11-10T09:00:00.000Z", "accountId": account_id, "platform": "linkedin",
        "accountName": "Acme", "text": text, "workspaceId": "ws1",
    }


def _created(account_id: str, post_id: str, text: str) -> dict:
    return {"status": "created", "postId": post_id, "accountId": account_id, "platform": "x", "text": text,
            "accountName": "Acme X", "accountHandle": "acme", "hashtags": [], "blocked": False}


async def test_a_duplicate_answers_the_existing_post(monkeypatch):
    sent = _route(monkeypatch, lambda specs: [_duplicate("acc1", "old1", specs[0]["text"])])
    result = await server.create_post(text="Spring line is live", account_id="acc1")

    assert result["duplicateOf"] == "old1" and result["postId"] == "old1"
    assert result["created"] is False and result["success"] is True
    assert result["status"] == "scheduled" and result["scheduled"] is True
    assert result["scheduledFor"] == "2026-11-10T09:00:00.000Z"
    assert "editUrl" in result and "allow_duplicate=true" in result["nextStep"]
    assert "voiceReminder" not in result
    assert sent[0]["allow_duplicate"] is False and sent[0]["first_must_succeed"] is True


async def test_allow_duplicate_is_passed_through(monkeypatch):
    sent = _route(monkeypatch, lambda specs: [_created("acc1", "new1", specs[0]["text"])])
    result = await server.create_post(text="Spring line is live", account_id="acc1", allow_duplicate=True)
    assert result["postId"] == "new1" and "duplicateOf" not in result
    assert sent[0]["allow_duplicate"] is True


async def test_posts_mix_created_and_duplicate_rows(monkeypatch):
    sent = _route(
        monkeypatch,
        lambda specs: [_duplicate("acc1", "old1", specs[0]["text"]), _created("acc2", "new2", specs[1]["text"])],
    )
    result = await server.create_post(
        posts=[{"account_id": "acc1", "text": "Same as before"}, {"account_id": "acc2", "text": "New on X"}]
    )
    assert result["createdCount"] == 1
    assert result["postIds"] == ["new2", "old1"] and result["duplicateIds"] == ["old1"]
    assert result["posts"][0]["duplicateOf"] == "old1" and result["posts"][0]["created"] is False
    assert "duplicateOf" not in result["posts"][1]
    assert "allow_duplicate=true" in result["nextStep"]
    assert sent[0]["allow_duplicate"] is False


async def test_posts_all_duplicates_is_not_an_error(monkeypatch):
    _route(monkeypatch, lambda specs: [_duplicate("acc1", "old1", specs[0]["text"])])
    result = await server.create_post(posts=[{"account_id": "acc1", "text": "Same as before"}])
    assert "error" not in result
    assert result["createdCount"] == 0 and result["postIds"] == ["old1"]


def test_the_client_sends_allow_duplicate_only_when_set(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append(payload) or {})
    nextjs_client.create_drafts("ws1", [{"accountId": "a", "text": "t"}], owner_id="u", request_id="r")
    nextjs_client.create_drafts("ws1", [{"accountId": "a", "text": "t"}], owner_id="u", request_id="r", allow_duplicate=True)
    assert "allowDuplicate" not in sent[0] and sent[1]["allowDuplicate"] is True


def test_duplicate_of_is_counted_in_the_result_summary():
    assert "duplicateOf" in mcp_results._SUMMARY_PRESENCE_KEYS
