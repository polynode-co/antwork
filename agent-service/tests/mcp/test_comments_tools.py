"""`get_post(include_comments=True)` and `reply_to_comment`, over the Next.js comments routes.

The engine is `src/lib/comments/service.ts` behind the internal
`post-comments` and `reply-comment` routes (`test/unit/comments-routes.test.ts`
holds those). Here: what the tools send, what they hand the model, and that
every refusal comes back as `{"error": ...}`, never a raise.
"""

from __future__ import annotations

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws-1"
USER = "user-1"
COMMENTS = {
    "ok": True,
    "postId": "p1",
    "platform": "mastodon",
    "accountId": "acc1",
    "comments": [{"id": "c1", "parentId": "555", "text": "hi", "canReply": True, "replies": []}],
    "nextCursor": None,
    "reply": {"allowed": True, "topLevel": True},
}


@pytest.fixture(autouse=True)
def _ctx(monkeypatch):
    context.set_user_context(USER, ["read", "write", "publish"])

    async def resolve(_w=None):
        return WID

    monkeypatch.setattr(server, "resolve_workspace_id", resolve)


def _stub_post(monkeypatch, status="published"):
    async def read(post_id, workspace_id):
        return {"id": post_id, "status": status, "text": "hello"}

    monkeypatch.setattr(server, "_get_post_via_next", read)


def _tools() -> dict:
    return {t.name: t for t in server.mcp._tool_manager.list_tools()}


async def test_get_post_leaves_comments_out_unless_asked(monkeypatch):
    _stub_post(monkeypatch)
    calls = []
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: calls.append(k) or COMMENTS)
    out = await server.get_post("p1")
    assert "comments" not in out
    assert calls == []


async def test_get_post_adds_the_latest_twenty_comments(monkeypatch):
    _stub_post(monkeypatch)
    calls = []

    def route(wid, **kwargs):
        calls.append({"wid": wid, **kwargs})
        return COMMENTS

    monkeypatch.setattr(nextjs_client, "post_comments", route)
    out = await server.get_post("p1", include_comments=True)
    assert calls == [{"wid": WID, "actor_id": USER, "post_id": "p1", "limit": 20}]
    assert out["comments"] == COMMENTS["comments"]
    assert out["commentReply"] == {"allowed": True, "topLevel": True}
    assert "moreComments" not in out


async def test_get_post_says_when_x_search_misses_older_replies(monkeypatch):
    _stub_post(monkeypatch)
    note = "This network only searches replies from the last 7 days and this post is older."
    read = {**COMMENTS, "platform": "x", "comments": [], "olderThanSearchWindow": True, "note": note}
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: read)
    out = await server.get_post("p1", include_comments=True)
    assert out["comments"] == []
    assert out["commentsNote"] == note


async def test_get_post_skips_comments_on_a_draft(monkeypatch):
    _stub_post(monkeypatch, status="draft")
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: pytest.fail("no read for a draft"))
    out = await server.get_post("p1", include_comments=True)
    assert "comments" not in out and "commentsUnavailable" not in out


async def test_get_post_carries_a_comments_refusal_without_failing(monkeypatch):
    _stub_post(monkeypatch)
    refusal = {"error": "comments_unsupported", "message": "TikTok doesn't share comments.", "reason": "no_comments_api"}

    def route(*_a, **_k):
        raise nextjs_client.InternalRefusal(refusal)

    monkeypatch.setattr(nextjs_client, "post_comments", route)
    out = await server.get_post("p1", include_comments=True)
    assert out["text"] == "hello"
    assert out["commentsUnavailable"] == refusal


RECONNECT = {
    "error": "reconnect_for_comments",
    "message": "The network refused this account's permission to read or reply to comments. Reconnect the account and try again.",
    "accountId": "fb1",
    "reconnectUrl": "https://antwork.io/connect/facebook?reauthenticate=true&accountId=fb1",
    "nextStep": "Give the user reconnectUrl once.",
}


async def test_a_reconnect_refusal_reaches_the_model_with_its_link(monkeypatch):
    # The refusal named no link, and one AI asked the same post 13 times over four days (#3543).
    _stub_post(monkeypatch)

    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal(dict(RECONNECT))

    monkeypatch.setattr(nextjs_client, "post_comments", refuse)
    monkeypatch.setattr(nextjs_client, "reply_comment", refuse)
    out = await server.get_post("p1", include_comments=True)
    assert out["commentsUnavailable"] == RECONNECT
    assert await server.reply_to_comment("p1", text="thanks", comment_id="c1") == RECONNECT


NEVER_SHARE = ("TikTok", "Pinterest", "Google Business Profile", "Slack", "Discord", "Telegram", "LinkedIn personal profiles")


def _description(name: str) -> str:
    tool = {t.name: t for t in server.mcp._tool_manager.list_tools()}[name]
    return " ".join((tool.description or "").split())


@pytest.mark.parametrize("name", ["get_post", "fetch_platform_posts"])
def test_comment_tools_name_the_networks_that_never_share_comments(name):
    # A comment sweep asked TikTok and Pinterest post by post, refused each time within seconds (#3420).
    desc = _description(name)
    for network in NEVER_SHARE:
        assert network in desc
    assert "never share comments" in desc


async def test_reply_sends_the_approved_text(monkeypatch):
    calls = []

    def route(wid, **kwargs):
        calls.append({"wid": wid, **kwargs})
        return {"ok": True, "postId": "p1", "platform": "mastodon", "comment": {"id": "c9", "text": "thanks"}}

    monkeypatch.setattr(nextjs_client, "reply_comment", route)
    out = await server.reply_to_comment("p1", "thanks", comment_id="c1")
    assert calls == [{"wid": WID, "actor_id": USER, "post_id": "p1", "comment_id": "c1", "text": "thanks"}]
    assert out == {"success": True, "postId": "p1", "platform": "mastodon", "comment": {"id": "c9", "text": "thanks"}}


async def test_reply_without_a_comment_answers_the_post(monkeypatch):
    calls = []
    monkeypatch.setattr(nextjs_client, "reply_comment", lambda wid, **k: calls.append(k) or {"comment": {}})
    await server.reply_to_comment("p1", "hello all")
    assert calls[0]["comment_id"] is None


@pytest.mark.parametrize(
    "raised, expected",
    [
        (nextjs_client.InternalRefusal({"error": "invalid_text", "message": "Too long"}), {"error": "invalid_text", "message": "Too long"}),
        (nextjs_client.InternalServerError("boom", 500), {"error": "Failed to send the reply."}),
    ],
)
async def test_reply_returns_errors_and_never_raises(monkeypatch, raised, expected):
    def route(*_a, **_k):
        raise raised

    monkeypatch.setattr(nextjs_client, "reply_comment", route)
    assert await server.reply_to_comment("p1", "x") == expected


def test_reply_is_an_open_world_write_on_the_publish_scope():
    tool = _tools()["reply_to_comment"]
    assert tool.annotations.read_only_hint is False
    assert tool.annotations.open_world_hint is True
    assert tool.annotations.destructive_hint is False
    assert _tools()["get_post"].annotations.open_world_hint is True


async def test_reply_needs_the_publish_scope(monkeypatch):
    context.set_user_context(USER, ["read", "write"])
    monkeypatch.setattr(nextjs_client, "reply_comment", lambda *a, **k: pytest.fail("must not be called"))
    # The scope gate is the protocol's error (`requires`), as on publish_post.
    with pytest.raises(Exception, match="Missing required scope 'publish'"):
        await server.reply_to_comment("p1", "x")


async def test_hide_goes_to_the_hide_route_not_the_reply_one(monkeypatch):
    calls = []
    monkeypatch.setattr(nextjs_client, "reply_comment", lambda *a, **k: pytest.fail("a hide is not a reply"))
    monkeypatch.setattr(
        nextjs_client,
        "hide_comment",
        lambda wid, **k: calls.append({"wid": wid, **k}) or {"postId": "p1", "platform": "threads", "commentId": "c1", "hidden": True},
    )
    out = await server.reply_to_comment("p1", comment_id="c1", hide=True)
    assert calls == [{"wid": WID, "actor_id": USER, "post_id": "p1", "comment_id": "c1", "hidden": True}]
    assert out == {"success": True, "postId": "p1", "platform": "threads", "commentId": "c1", "hidden": True}


async def test_unhide_and_its_refusals(monkeypatch):
    calls = []
    monkeypatch.setattr(nextjs_client, "hide_comment", lambda wid, **k: calls.append(k) or {"hidden": False})
    await server.reply_to_comment("p1", comment_id="c1", hide=False)
    assert calls[0]["hidden"] is False

    assert (await server.reply_to_comment("p1", hide=True))["error"] == "invalid_arguments"

    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "comments_unsupported", "message": "not yet"})

    monkeypatch.setattr(nextjs_client, "hide_comment", refuse)
    assert await server.reply_to_comment("p1", comment_id="c1", hide=True) == {"error": "comments_unsupported", "message": "not yet"}


async def test_a_reply_without_text_or_hide_is_refused(monkeypatch):
    monkeypatch.setattr(nextjs_client, "reply_comment", lambda *a, **k: pytest.fail("must not be called"))
    assert (await server.reply_to_comment("p1", comment_id="c1"))["error"] == "invalid_text"


async def test_get_post_says_when_comments_can_be_hidden(monkeypatch):
    _stub_post(monkeypatch)
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: {**COMMENTS, "moderation": {"allowed": True}})
    out = await server.get_post("p1", include_comments=True)
    assert out["commentModeration"] == {"allowed": True}
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: {**COMMENTS, "moderation": {"allowed": False}})
    assert "commentModeration" not in await server.get_post("p1", include_comments=True)


def test_the_instructions_require_approval_before_a_reply():
    text = server.mcp.instructions or ""
    assert "reply_to_comment" in text
    assert "exact text the user approved" in text


# #3367: an account's own post made outside Antwork, by the id fetch_platform_posts gave.
OUTSIDE = {
    **COMMENTS,
    "postId": None,
    "platformPostId": "1849",
    "platform": "threads",
    "reply": {"allowed": False, "topLevel": False, "reason": "meta_reply_permission"},
}


async def test_get_post_with_account_id_reads_an_outside_posts_comments(monkeypatch):
    monkeypatch.setattr(server, "_get_post_via_next", lambda *a, **k: pytest.fail("no Antwork post to read"))
    calls = []

    def route(wid, **kwargs):
        calls.append({"wid": wid, **kwargs})
        return OUTSIDE

    monkeypatch.setattr(nextjs_client, "post_comments", route)
    out = await server.get_post("1849", account_id="acc1")
    assert calls == [{"wid": WID, "actor_id": USER, "post_id": "1849", "limit": 20, "account_id": "acc1"}]
    assert out == {
        "accountId": "acc1",
        "platformPostId": "1849",
        "platform": "threads",
        "comments": COMMENTS["comments"],
        "commentReply": {"allowed": False, "topLevel": False, "reason": "meta_reply_permission"},
    }


async def test_get_post_with_account_id_answers_a_refusal_as_the_answer(monkeypatch):
    refusal = {"error": "not_own_post", "message": "This is not one of this account's 25 newest posts on the network."}

    def route(*_a, **_k):
        raise nextjs_client.InternalRefusal(refusal)

    monkeypatch.setattr(nextjs_client, "post_comments", route)
    assert await server.get_post("999", account_id="acc1") == refusal


async def test_get_post_with_an_unknown_account_id_answers_account_not_found(monkeypatch):
    # #383: the wrong id is the account's, and the answer is scored an expected refusal.
    from app.analytics.mcp_results import _reported_error

    refusal = {
        "error": "account_not_found",
        "message": "No connected account with this id in this workspace.",
        "nextStep": "list_social_accounts returns the ids of the workspace's accounts.",
    }

    def route(*_a, **_k):
        raise nextjs_client.InternalRefusal(refusal)

    monkeypatch.setattr(nextjs_client, "post_comments", route)
    out = await server.get_post("999", account_id="not-an-account")
    assert out == refusal
    outcome = _reported_error({"structuredContent": out})
    assert outcome is not None and outcome.code == "account_not_found" and outcome.expected


async def test_get_post_account_id_without_a_post_id_is_refused(monkeypatch):
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: pytest.fail("refused before any read"))
    out = await server.get_post(account_id="acc1")
    assert out["error"] == "invalid_arguments"
    assert "post_id" in out["message"]


def test_get_post_says_account_id_is_only_for_one_network_post():
    # AIs reading Antwork posts by post_ids added account_id as if it picked the account (#3447, #371).
    desc = _description("get_post")
    assert "with `post_ids`, `account_id` is not used" in desc
    assert "account_id plays no part here." in desc
    assert "It does not pick the account of Antwork posts." in desc
    assert "Without it the read is of Antwork posts, by post_id or post_ids." in desc


async def test_get_post_account_id_with_post_ids_reads_the_posts_and_says_it_was_not_used(monkeypatch):
    # A refusal telling them to drop account_id did not stop the retries: the read goes ahead.
    calls = []

    async def read(ids, workspace_id):
        calls.append(ids)
        return {"posts": [{"id": i, "status": "draft"} for i in ids]}

    monkeypatch.setattr(server, "_get_posts_via_next", read)
    monkeypatch.setattr(nextjs_client, "post_comments", lambda *a, **k: pytest.fail("no network comments read"))
    out = await server.get_post(post_ids=["a", "b"], account_id="acc1")
    assert "error" not in out
    assert calls == [["a", "b"]]
    assert [p["id"] for p in out["posts"]] == ["a", "b"]
    assert "account_id was not used" in out["note"]
    assert "note" not in await server.get_post(post_ids=["a"])


@pytest.mark.parametrize("include_comments", [True, False])
@pytest.mark.parametrize("post_id", ["0a1b2c3d4e5f60718293", "Zk3vQ9xLm2RtY7wBn5Hc"])
async def test_get_post_reads_an_antwork_post_id_sent_with_account_id(monkeypatch, post_id, include_comments):
    # #542: read as a network's id, it was refused as `not_own_post`.
    _stub_post(monkeypatch)
    calls = []
    monkeypatch.setattr(nextjs_client, "post_comments", lambda wid, **k: calls.append(k) or COMMENTS)
    out = await server.get_post(post_id, account_id="acc1", include_comments=include_comments)
    assert calls == [{"actor_id": USER, "post_id": post_id, "limit": 20}]
    assert out["id"] == post_id
    assert out["comments"] == COMMENTS["comments"]
    assert "account_id was not used" in out["note"]


@pytest.mark.parametrize(
    "post_id",
    ["18490000000000000001", "1849000000000000001", "urn:li:share:7400000", "dQw4w9WgXcQ", "https://x.com/a/status/1849"],
)
async def test_get_post_still_reads_a_network_id_on_the_account(monkeypatch, post_id):
    monkeypatch.setattr(server, "_get_post_via_next", lambda *a, **k: pytest.fail("no Antwork post to read"))
    calls = []
    monkeypatch.setattr(nextjs_client, "post_comments", lambda wid, **k: calls.append(k) or OUTSIDE)
    out = await server.get_post(post_id, account_id="acc1", include_comments=True)
    assert calls[0]["post_id"] == post_id and calls[0]["account_id"] == "acc1"
    assert "note" not in out


ANTWORK_ID = "0a1b2c3d4e5f60718293"


def _stub_read_in(monkeypatch, answer):
    async def read(post_id, wid):
        return answer

    monkeypatch.setattr(server, "_read_post_in", read)


async def test_reply_and_hide_on_an_antwork_post_id_drop_its_own_account_id(monkeypatch):
    _stub_read_in(monkeypatch, {"id": ANTWORK_ID, "accountId": "acc1"})
    calls = []
    monkeypatch.setattr(nextjs_client, "reply_comment", lambda wid, **k: calls.append(k) or {"postId": ANTWORK_ID, "platform": "x"})
    monkeypatch.setattr(nextjs_client, "hide_comment", lambda wid, **k: calls.append(k) or {"hidden": True})
    out = await server.reply_to_comment(ANTWORK_ID, "thanks", comment_id="c1", account_id="acc1")
    assert calls == [{"actor_id": USER, "post_id": ANTWORK_ID, "comment_id": "c1", "text": "thanks"}]
    assert out["success"] is True and out["postId"] == ANTWORK_ID
    assert "account_id was not used" in out["note"]
    hidden = await server.reply_to_comment(ANTWORK_ID, comment_id="c1", hide=True, account_id="acc1")
    assert hidden["hidden"] is True and len(calls) == 2


@pytest.mark.parametrize(
    "read, error",
    [({"id": ANTWORK_ID, "accountId": "acc2"}, "invalid_arguments"), ({"error": "Post not found."}, "Post not found.")],
)
async def test_reply_never_goes_out_as_an_account_the_call_did_not_name(monkeypatch, read, error):
    _stub_read_in(monkeypatch, read)
    monkeypatch.setattr(nextjs_client, "reply_comment", lambda *a, **k: pytest.fail("nothing is sent"))
    out = await server.reply_to_comment(ANTWORK_ID, "thanks", account_id="acc1")
    assert out["error"] == error


async def test_reply_with_account_id_answers_an_outside_post(monkeypatch):
    calls = []

    def route(wid, **kwargs):
        calls.append(kwargs)
        return {"ok": True, "postId": None, "platformPostId": "1849", "platform": "x", "comment": {"id": "c9"}}

    monkeypatch.setattr(nextjs_client, "reply_comment", route)
    out = await server.reply_to_comment("1849", "thanks", comment_id="c1", account_id="acc1")
    assert calls == [{"actor_id": USER, "post_id": "1849", "comment_id": "c1", "text": "thanks", "account_id": "acc1"}]
    assert out == {"success": True, "accountId": "acc1", "platformPostId": "1849", "platform": "x", "comment": {"id": "c9"}}


async def test_reply_with_account_id_passes_a_refusal_through_and_never_hides(monkeypatch):
    def refuse(*_a, **_k):
        raise nextjs_client.InternalRefusal({"error": "not_own_post", "message": "not the account's own"})

    monkeypatch.setattr(nextjs_client, "reply_comment", refuse)
    assert (await server.reply_to_comment("999", "hi", account_id="acc1"))["error"] == "not_own_post"
    monkeypatch.setattr(nextjs_client, "hide_comment", lambda *a, **k: pytest.fail("hiding is for Antwork posts"))
    assert (await server.reply_to_comment("1849", comment_id="c1", hide=True, account_id="acc1"))["error"] == "comments_unsupported"


def test_the_client_sends_an_account_post_instead_of_a_post_id(monkeypatch):
    sent = []
    monkeypatch.setattr(nextjs_client, "_call", lambda url, payload, timeout: sent.append(payload) or {})
    nextjs_client.post_comments(WID, actor_id=USER, post_id="1849", account_id="acc1")
    nextjs_client.reply_comment(WID, actor_id=USER, post_id="1849", comment_id=None, text="hi", account_id="acc1")
    nextjs_client.post_comments(WID, actor_id=USER, post_id="p1")
    assert sent[0] == {"actorId": USER, "accountId": "acc1", "platformPostId": "1849", "limit": 20}
    assert sent[1] == {"actorId": USER, "accountId": "acc1", "platformPostId": "1849", "text": "hi"}
    assert sent[2] == {"actorId": USER, "postId": "p1", "limit": 20}
