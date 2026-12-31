"""One TikTok ask for a batch (#3047).

`tiktok_choices_needed` stopped a batch of videos from being scheduled.
Each video was refused
with its own full choices block and the AI asked once per video; flat settings
for two TikTok posts in `post_ids` were refused as `invalid_arguments`. Now a
batch answers one `tiktokChoicesNeeded`, and one flat answer covers every
TikTok post of one account in the call, each still checked by the Next route
against live creator info (a post the answer does not fit is refused alone).
"""

from __future__ import annotations

import copy

import pytest

from app.mcp import context, nextjs_client, server

WID = "ws1"
POSTS = {
    "c1": {"id": "c1", "workspaceId": WID, "platform": "tiktok", "accountId": "tt-a", "status": "draft"},
    "c2": {"id": "c2", "workspaceId": WID, "platform": "tiktok", "accountId": "tt-a", "status": "draft"},
    "c3": {"id": "c3", "workspaceId": WID, "platform": "tiktok", "accountId": "tt-a", "status": "draft"},
    "b1": {"id": "b1", "workspaceId": WID, "platform": "tiktok", "accountId": "tt-b", "status": "draft"},
    "ig": {"id": "ig", "workspaceId": WID, "platform": "instagram", "accountId": "ig-a", "status": "draft"},
}
ANSWER = {
    "privacyLevel": "PUBLIC_TO_EVERYONE",
    "allowComment": True,
    "allowDuet": False,
    "allowStitch": False,
    "commercialContent": {"enabled": False},
    "userConsented": True,
}
#: The privacy levels each account's creator info offers.
OFFERED = {"tt-a": ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], "tt-b": ["SELF_ONLY"]}


def _choices(post_id: str) -> dict:
    account = POSTS[post_id]["accountId"]
    return {
        "creator": {"nickname": f"nick-{account}"},
        "privacyLevel": {"default": None, "options": [{"value": v} for v in OFFERED[account]]},
        "preview": {"text": f"caption of {post_id} " + "x" * 200, "mediaUrls": []},
        "videoDurationSec": 30,
        "nextStep": "per-post next step",
    }


def _route(post_id: str, settings: dict | None) -> None:
    """The Next route's TikTok check, as `resolveTikTokDispatch` answers it."""
    if POSTS[post_id]["platform"] != "tiktok":
        return
    if settings is None:
        raise nextjs_client.InternalRefusal({
            "error": "tiktok_choices_needed", "message": "TikTok needs the owner's choices.",
            "platform": "tiktok", "postId": post_id, "tiktokChoices": _choices(post_id),
        })
    if settings.get("privacyLevel") not in OFFERED[POSTS[post_id]["accountId"]]:
        raise nextjs_client.InternalRefusal({
            "error": "tiktok_choices_needed", "message": "These TikTok settings cannot be used.",
            "platform": "tiktok", "postId": post_id,
            "problems": [{"field": "privacyLevel", "code": "not_offered"}], "tiktokChoices": _choices(post_id),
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
        settings = extra.get("tiktok_settings")
        calls.append((post_id, settings))
        _route(post_id, settings)
        return {"success": True, "postId": post_id, "scheduledFor": when, "platform": POSTS[post_id]["platform"]}

    def publish(_wid, post_id, *, actor_id, **extra):
        settings = extra.get("tiktok_settings")
        calls.append((post_id, settings))
        _route(post_id, settings)
        return {"success": True, "postId": post_id}

    monkeypatch.setattr(server, "get_post_by_id", lambda pid, *_: copy.deepcopy(POSTS.get(pid)))
    monkeypatch.setattr(server, "resolve_workspace_id", _async(WID))
    monkeypatch.setattr(server, "_resolve_wid", _async(WID))
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(server, "get_posts_replacing", lambda *_a: [])
    monkeypatch.setattr(server, "_wait_for_campaign_completion", _async({}))
    monkeypatch.setattr(server, "_with_first_publish_offers", lambda payload, *_a: _async(payload)())
    monkeypatch.setattr(nextjs_client, "schedule_post", schedule)
    monkeypatch.setattr(nextjs_client, "publish_post", publish)
    context.set_user_context("u1", ["read", "write", "publish", "media"])
    return calls


WHEN = "2026-12-01T10:00:00Z"


async def test_one_answer_schedules_every_clip_of_one_account(sent):
    out = await server.schedule_post(post_ids=["c1", "c2", "c3", "ig"], scheduled_for=WHEN, tiktok_settings=ANSWER)
    assert out["scheduledCount"] == 4
    assert sorted(sent) == sorted([("c1", ANSWER), ("c2", ANSWER), ("c3", ANSWER), ("ig", None)])
    assert "tiktokChoicesNeeded" not in out


async def test_no_answer_asks_once_for_the_whole_batch(sent):
    out = await server.schedule_post(post_ids=["c1", "c2", "c3"], scheduled_for=WHEN)
    ask = out["tiktokChoicesNeeded"]
    assert ask["postIds"] == ["c1", "c2", "c3"]
    assert len(ask["accounts"]) == 1
    group = ask["accounts"][0]
    assert group["creator"] == "nick-tt-a"
    assert [p["postId"] for p in group["posts"]] == ["c1", "c2", "c3"]
    assert group["posts"][0]["text"].startswith("caption of c1") and len(group["posts"][0]["text"]) <= 100
    assert group["posts"][0]["videoDurationSec"] == 30
    # One block of choices for the account, without one post's preview or next step.
    assert group["tiktokChoices"]["privacyLevel"]["default"] is None
    assert "preview" not in group["tiktokChoices"] and "nextStep" not in group["tiktokChoices"]
    assert "ask ONCE" in ask["nextStep"] and "one flat tiktok_settings" in ask["nextStep"]
    assert "Never pick for them" in ask["nextStep"]
    # Each row keeps its code; the block is only in the one ask.
    for row in out["posts"]:
        assert row["error"] == "tiktok_choices_needed"
        assert "tiktokChoices" not in row


def _asking_row(post_id: str, *, photo: bool) -> dict:
    keys = ["allowComment"] if photo else ["allowComment", "allowDuet", "allowStitch"]
    choices = {**_choices(post_id), "interactions": [{"key": k} for k in keys]}
    if photo:
        del choices["videoDurationSec"]
    return {"postId": post_id, "error": "tiktok_choices_needed", "tiktokChoices": choices}


@pytest.mark.parametrize("order", [("photo", "video"), ("video", "photo")])
async def test_photos_and_a_video_are_asked_once_and_the_photos_take_no_duet(sent, monkeypatch, order):
    rows = {pid: _asking_row(pid, photo=kind == "photo") for pid, kind in zip(("c1", "c2"), order, strict=True)}

    def refuse(_wid, post_id, when, *, actor_id, **_extra):
        raise nextjs_client.InternalRefusal({"message": "m", "platform": "tiktok", **copy.deepcopy(rows[post_id])})

    monkeypatch.setattr(nextjs_client, "schedule_post", refuse)
    out = await server.schedule_post(post_ids=["c1", "c2"], scheduled_for=WHEN)
    ask = out["tiktokChoicesNeeded"]
    group = ask["accounts"][0]
    assert [bool(p.get("photoPost")) for p in group["posts"]] == [kind == "photo" for kind in order]
    # The block shown asks everything the video needs, whichever post came first.
    assert [i["key"] for i in group["tiktokChoices"]["interactions"]] == ["allowComment", "allowDuet", "allowStitch"]
    assert "keyed by post id" in ask["nextStep"] and "photoPost" in ask["nextStep"]


async def test_a_batch_of_photo_posts_is_asked_comments_only(sent, monkeypatch):
    def refuse(_wid, post_id, when, *, actor_id, **_extra):
        raise nextjs_client.InternalRefusal({"message": "m", "platform": "tiktok", **_asking_row(post_id, photo=True)})

    monkeypatch.setattr(nextjs_client, "schedule_post", refuse)
    out = await server.schedule_post(post_ids=["c1", "c2"], scheduled_for=WHEN)
    next_step = out["tiktokChoicesNeeded"]["nextStep"]
    assert "one flat tiktok_settings {privacyLevel, allowComment, commercialContent" in next_step
    assert "allowDuet" not in next_step


async def test_the_ask_groups_two_accounts_and_never_offers_one_answer_for_both(sent):
    out = await server.publish_post(post_ids=["c1", "c2", "b1"])
    ask = out["tiktokChoicesNeeded"]
    assert [g["creator"] for g in ask["accounts"]] == ["nick-tt-a", "nick-tt-b"]
    assert "2 TikTok accounts" in ask["nextStep"] and "keyed by post id" in ask["nextStep"]


async def test_one_flat_answer_for_two_accounts_is_refused_before_anything_is_sent(sent):
    out = await server.schedule_post(post_ids=["c1", "b1"], scheduled_for=WHEN, tiktok_settings=ANSWER)
    assert out["error"] == "invalid_arguments"
    assert sent == []


async def test_a_post_the_answer_does_not_fit_is_refused_alone(sent):
    keyed = {"c1": ANSWER, "b1": ANSWER}  # tt-b offers only SELF_ONLY
    out = await server.publish_post(post_ids=["c1", "b1"], tiktok_settings=keyed)
    rows = {r["postId"]: r for r in out["posts"]}
    assert rows["c1"]["status"] != "refused"
    assert rows["b1"]["status"] == "refused" and rows["b1"]["problems"]
    # Its own choices stay on the row: the one ask is only for posts sent without an answer.
    assert "tiktokChoices" in rows["b1"]
    assert "tiktokChoicesNeeded" not in out


async def test_schedules_with_one_shared_answer_cover_one_accounts_clips(sent):
    out = await server.schedule_post(
        schedules=[{"post_id": "c1", "scheduled_for": WHEN}, {"post_id": "c2", "scheduled_for": "2026-12-01T14:00:00Z"}],
        tiktok_settings=ANSWER,
    )
    assert out["scheduledCount"] == 2
    assert [s for _p, s in sent] == [ANSWER, ANSWER]


async def test_schedules_with_one_shared_answer_for_two_accounts_are_refused(sent):
    out = await server.schedule_post(
        schedules=[{"post_id": "c1", "scheduled_for": WHEN}, {"post_id": "b1", "scheduled_for": WHEN}],
        tiktok_settings=ANSWER,
    )
    assert out["error"] == "invalid_arguments"
    assert sent == []


async def test_schedules_without_an_answer_ask_once(sent):
    out = await server.schedule_post(schedules=[{"post_id": "c1", "scheduled_for": WHEN}, {"post_id": "c2", "scheduled_for": WHEN}])
    assert out["tiktokChoicesNeeded"]["postIds"] == ["c1", "c2"]
    assert all("tiktokChoices" not in r for r in out["posts"])


async def test_a_single_post_keeps_its_own_refusal(sent):
    out = await server.schedule_post(post_id="c1", scheduled_for=WHEN)
    assert out["error"] == "tiktok_choices_needed"
    assert "tiktokChoices" in out and "tiktokChoicesNeeded" not in out
