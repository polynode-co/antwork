"""MCP hashtags go into the post text, where every publisher reads them.

`create_post(hashtags=[...])` stored them only in `content.hashtags`, which no
text publisher reads (YouTube uses it as video tags), so posts published from
MCP went out without them (prd, 2026-10-19). They are now folded into the text
at write time, so the text is the only copy and the character limit counts
them. YouTube keeps the list as tags and its text untouched.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import server
from app.mcp.hashtags import dispatch_text, fold_for_platform

WID = "ws-1"

ACCOUNTS = {
    "acc-li": {"id": "acc-li", "workspaceId": WID, "platform": "linkedin", "isActive": True},
    "acc-x": {"id": "acc-x", "workspaceId": WID, "platform": "x", "isActive": True},
    "acc-yt": {"id": "acc-yt", "workspaceId": WID, "platform": "youtube", "isActive": True},
}


@pytest.fixture
def drafts():
    written: list[dict] = []

    def _create_draft_post(**kwargs):
        written.append(kwargs)
        return f"post-{len(written)}"

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=_create_draft_post),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


def _create(**kwargs):
    return asyncio.run(server.create_post(**kwargs))


def test_create_post_folds_hashtags_into_the_text(drafts):
    result = _create(account_id="acc-li", text="Shipped it #AI", hashtags="ai,#claude, Claude")

    assert drafts[0]["text"] == "Shipped it #AI\n\n#claude"
    assert drafts[0]["hashtags"] == []
    assert result["text"] == "Shipped it #AI\n\n#claude"
    assert result["characterCount"] == len("Shipped it #AI\n\n#claude")


def test_variants_fold_each_version(drafts):
    _create(account_id="acc-li", text="A", variants=["B #launch"], hashtags=["launch"])
    assert [d["text"] for d in drafts] == ["A\n\n#launch", "B #launch"]


def test_x_limit_counts_the_folded_tags(drafts):
    text = "a" * 270
    result = _create(account_id="acc-x", text=text, hashtags=["launchday"])

    assert drafts[0]["text"] == text + "\n\n#launchday"
    assert result["characterCount"] == 282
    assert result["overLimit"] is True


def test_youtube_keeps_tags_apart(drafts):
    result = _create(account_id="acc-yt", text="My video", hashtags=["shorts", "ai"])

    assert drafts[0]["text"] == "My video"
    assert drafts[0]["hashtags"] == ["shorts", "ai"]
    assert result["hashtags"] == ["shorts", "ai"]


def test_create_campaign_variants_fold(drafts):
    asyncio.run(
        server.create_campaign(
            variants=[
                {"account_id": "acc-li", "text": "Launch", "hashtags": ["b2b"]},
                {"account_id": "acc-yt", "text": "Launch video", "hashtags": ["b2b"]},
            ]
        )
    )
    by_account = {d["account_id"]: d for d in drafts}
    assert by_account["acc-li"]["text"] == "Launch\n\n#b2b"
    assert by_account["acc-yt"]["text"] == "Launch video"
    assert by_account["acc-yt"]["hashtags"] == ["b2b"]


# --- update_post -------------------------------------------------------------


@pytest.fixture
def stored(monkeypatch):
    post = {
        "id": "p1",
        "workspaceId": WID,
        "status": "draft",
        "platform": "linkedin",
        "accountId": "acc-li",
        "text": "Old copy #ai",
        "hashtags": [],
    }
    writes: list[dict] = []

    async def _wid(*_a, **_k):
        return WID

    monkeypatch.setattr(server, "get_post_by_id", lambda _pid, *_: post)
    monkeypatch.setattr(server, "update_post", lambda **kw: writes.append(kw) or True)
    monkeypatch.setattr(server, "resolve_workspace_id", _wid)
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")

    async def _stamp(payload, *_a, **_k):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", _stamp)
    return post, writes


async def test_update_post_folds_into_the_stored_text(stored):
    _post, writes = stored
    await server.update_post_tool(post_id="p1", hashtags=["AI", "growth"])

    assert writes[0]["text"] == "Old copy #ai\n\n#growth"
    assert writes[0]["hashtags"] == []


async def test_update_post_folds_into_the_new_text(stored):
    _post, writes = stored
    await server.update_post_tool(post_id="p1", text="New copy", hashtags=["ai"])
    assert writes[0]["text"] == "New copy\n\n#ai"


async def test_update_post_with_tags_already_present_leaves_the_text(stored):
    _post, writes = stored
    await server.update_post_tool(post_id="p1", hashtags=["ai"])
    assert writes[0]["text"] is None
    assert writes[0]["hashtags"] == []


async def test_update_post_on_youtube_keeps_the_list(stored):
    post, writes = stored
    post["platform"] = "youtube"
    await server.update_post_tool(post_id="p1", hashtags=["ai", "growth"])
    assert writes[0]["text"] is None
    assert writes[0]["hashtags"] == ["ai", "growth"]


# --- drafts written before folding ------------------------------------------


def test_dispatch_text_folds_a_leftover_list():
    old = {"platform": "x", "text": "Hi", "hashtags": ["ai"]}
    assert dispatch_text(old) == "Hi\n\n#ai"
    assert dispatch_text({**old, "platform": "youtube"}) == "Hi"


def test_dispatch_guard_counts_leftover_tags():
    old = {"platform": "x", "text": "a" * 275, "hashtags": ["launch"], "accountId": "acc-x"}
    refusal = asyncio.run(server._campaign_dispatch_guards(old, WID, verb="publish"))
    assert refusal and refusal["error"] == "over_character_limit"


def test_fold_for_platform_leaves_none_alone():
    assert fold_for_platform("linkedin", "x", None) == ("x", None)
