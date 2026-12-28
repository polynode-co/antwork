"""Per-upload consent for YouTube in the AI chat.

A YouTube post is scheduled or published only with the user's yes, given in
the conversation, to that post's summary. The Next route refuses
`youtube_consent_needed` with the summary; a batch comes back as one
`youtubeConsentNeeded` block naming every post, and the user's one answer
(`youtube_consent={"userConsented": true, "postIds": [...]}`) is sent on for
exactly the posts it names. No reuse shortcut exists for YouTube. Other
platforms never carry it.
"""

from __future__ import annotations

import copy

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws1"
POSTS = {
    "y1": {"id": "y1", "workspaceId": WID, "platform": "youtube", "accountId": "yt-a", "status": "draft"},
    "y2": {"id": "y2", "workspaceId": WID, "platform": "youtube", "accountId": "yt-a", "status": "draft"},
    "li": {"id": "li", "workspaceId": WID, "platform": "linkedin", "accountId": "li-a", "status": "draft"},
}
WHEN = "2026-12-20T10:00:00Z"


def _summary(post_id: str) -> dict:
    return {
        "postId": post_id,
        "video": [{"fileName": f"{post_id}.mp4", "url": f"https://x/{post_id}.mp4", "durationSec": 42}],
        "title": f"Title {post_id}",
        "descriptionStart": "desc",
        "visibility": "public",
        "madeForKids": False,
        "alteredOrSyntheticContent": None,
        "playlist": None,
        "scheduledFor": WHEN,
        "approveUrl": f"https://antwork.io/workspace/{WID}/youtube-approval?posts={post_id}",
    }


def _route(post_id: str, consent: dict | None) -> None:
    """The Next route's YouTube gate, as `youtubeSendGate` answers it."""
    if POSTS[post_id]["platform"] != "youtube":
        return
    if not (consent and consent.get("userConsented") is True):
        raise nextjs_client.InternalRefusal({
            "error": "youtube_consent_needed",
            "message": "needs the owner's yes",
            "platform": "youtube",
            "postId": post_id,
            "youtubeConsentNeeded": {"postIds": [post_id], "posts": [_summary(post_id)], "approveUrl": _summary(post_id)["approveUrl"]},
        })


def _async(value):
    async def inner(*_a, **_k):
        return value

    return inner


@pytest.fixture
def sent(monkeypatch):
    calls: list[tuple[str, dict | None]] = []

    async def stamp(payload, wid, **_k):
        return payload

    def schedule(_wid, post_id, when, *, actor_id, **extra):
        consent = extra.get("youtube_consent")
        calls.append((post_id, consent))
        _route(post_id, consent)
        return {"success": True, "postId": post_id, "scheduledFor": when, "platform": POSTS[post_id]["platform"]}

    def publish(_wid, post_id, *, actor_id, **extra):
        consent = extra.get("youtube_consent")
        calls.append((post_id, consent))
        _route(post_id, consent)
        return {"success": True, "postId": post_id}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid, *_: copy.deepcopy(POSTS.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "get_posts_replacing", lambda *_a: [])
    monkeypatch.setattr(server, "_wait_for_campaign_completion", _async({}))
    monkeypatch.setattr(server, "_wait_for_publish_completion", _async({"platformStatus": {}, "complete": True}))
    monkeypatch.setattr(server, "_with_first_publish_offers", lambda payload, *_a: _async(payload)())
    monkeypatch.setattr(nextjs_client, "schedule_post", schedule)
    monkeypatch.setattr(nextjs_client, "publish_post", publish)
    context.set_user_context("u1", ["read", "write", "publish", "media"])
    return calls


async def test_a_youtube_post_without_a_yes_is_refused_with_its_summary(sent):
    answer = await server.schedule_post(scheduled_for=WHEN, post_id="y1")
    assert answer["error"] == "youtube_consent_needed"
    assert answer["youtubeConsentNeeded"]["posts"][0]["title"] == "Title y1"
    assert sent == [("y1", None)]


async def test_a_batch_without_a_yes_asks_once_naming_every_post(sent):
    answer = await server.schedule_post(scheduled_for=WHEN, post_ids=["y1", "y2", "li"])
    ask = answer["youtubeConsentNeeded"]
    assert ask["postIds"] == ["y1", "y2"]
    assert [p["postId"] for p in ask["posts"]] == ["y1", "y2"]
    assert ask["approveUrl"].endswith("posts=y1,y2")
    # A chat caller reads both ways to say yes: some apps' tools have no `youtube_consent`.
    assert "`approveUrl`" in answer["message"] and "youtube_consent=" in answer["message"]
    assert "no person" not in answer["message"]
    # The rows keep the code, without a block each; LinkedIn went out untouched.
    rows = {r["postId"]: r for r in answer["posts"]}
    assert rows["y1"]["error"] == "youtube_consent_needed" and "youtubeConsentNeeded" not in rows["y1"]
    assert "`approveUrl`" in rows["y1"]["message"]
    assert rows["li"]["status"] == "scheduled"
    assert dict(sent)["li"] is None


async def test_one_yes_covers_the_posts_it_names_and_only_those(sent):
    answer = await server.schedule_post(
        scheduled_for=WHEN, post_ids=["y1", "y2"], youtube_consent={"userConsented": True, "postIds": ["y1"]}
    )
    consents = dict(sent)
    assert consents["y1"]["userConsented"] is True and consents["y1"]["batchSize"] == 1
    assert consents["y2"] is None
    rows = {r["postId"]: r for r in answer["posts"]}
    assert rows["y1"]["status"] == "scheduled"
    assert rows["y2"]["error"] == "youtube_consent_needed"


async def test_a_batch_yes_is_sent_for_every_named_post(sent):
    answer = await server.publish_post(
        post_ids=["y1", "y2"], youtube_consent={"userConsented": True, "postIds": ["y1", "y2"]}
    )
    assert all(c and c["batchSize"] == 2 for _pid, c in sent)
    assert "youtubeConsentNeeded" not in answer


async def test_one_post_may_leave_post_ids_out(sent):
    answer = await server.publish_post(post_id="y1", youtube_consent={"userConsented": True})
    assert sent[0][1]["userConsented"] is True
    assert "error" not in answer


async def test_there_is_no_reuse_shortcut_for_youtube(sent):
    answer = await server.publish_post(post_id="y1", youtube_consent={"useLast": True, "userConsented": True})
    assert answer["error"] == "invalid_arguments"
    assert sent == []


async def test_a_yes_that_is_not_true_is_no_yes(sent):
    answer = await server.publish_post(post_id="y1", youtube_consent={"userConsented": "yes"})
    assert answer["error"] == "youtube_consent_needed"
    assert sent == [("y1", None)]


async def test_other_platforms_never_carry_a_youtube_yes(sent):
    await server.schedule_post(
        scheduled_for=WHEN, post_ids=["li"], youtube_consent={"userConsented": True, "postIds": ["y1"]}
    )
    assert sent == [("li", None)]


def test_the_scope_does_not_outlive_a_call():
    server._enter_youtube_consent({"userConsented": True, "postIds": ["y1"]}, ["y1"])
    assert server._youtube_consent_extra("y1")
    server._enter_youtube_consent(None, ["y1"])
    assert server._youtube_consent_extra("y1") == {}


def test_a_routine_hold_keeps_its_approve_link():
    entry = server._pending_approval_entry(
        "y1",
        {"pendingApproval": True, "youtubeConsentHeld": True, "approveUrl": "https://a/x", "message": "m"},
        "youtube",
    )
    assert entry["youtubeConsentHeld"] is True and entry["approveUrl"] == "https://a/x"


async def test_a_youtube_reply_carries_the_users_yes_only_when_given(monkeypatch):
    seen: list[dict] = []

    def reply(_wid, **kw):
        seen.append(kw)
        if not kw.get("youtube_consent"):
            raise nextjs_client.InternalRefusal({
                "error": "youtube_consent_needed",
                "message": "needs a yes",
                "youtubeReplyConsentNeeded": {"commentId": "c1", "replyText": "thanks"},
            })
        return {"postId": "y1", "platform": "youtube", "comment": {"id": "r1"}}

    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(nextjs_client, "reply_comment", reply)
    context.set_user_context("u1", ["read", "write", "publish", "media"])

    asked = await server.reply_to_comment(post_id="y1", text="thanks", comment_id="c1")
    assert asked["error"] == "youtube_consent_needed"
    assert asked["youtubeReplyConsentNeeded"]["replyText"] == "thanks"

    done = await server.reply_to_comment(post_id="y1", text="thanks", comment_id="c1", youtube_consent={"userConsented": True})
    assert done["success"] is True
    assert seen[-1]["youtube_consent"]["userConsented"] is True
