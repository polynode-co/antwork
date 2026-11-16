"""A story with several files drafts one story post per file, as one set.

An Instagram or Facebook story is one photo or one video, so agents made a
create_post + add_media + send round per frame. `platform_options.publishType="story"` with several
`media_urls` now fans out into a story per file, in order, sharing a
`campaignId`, with proposed times a minute apart when `scheduled_for` is given.
"""

from __future__ import annotations

import itertools

from app.mcp import nextjs_client, server

LIB = "https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws1%2Fmedia%2F{}.jpg?alt=media"
FRAMES = [LIB.format(n) for n in ("a", "b", "c")]


def _route(monkeypatch):
    sent: list[dict] = []
    ids = itertools.count(1)

    def create_drafts(wid, specs, **kwargs):
        sent.append({"specs": specs, **kwargs})
        rows = [
            {"status": "created", "postId": f"p{next(ids)}", "accountId": s["accountId"], "platform": "instagram",
             "text": s["text"], "accountName": "Acme", "accountHandle": "acme", "hashtags": [], "blocked": False}
            for s in specs
        ]
        return {"createdCount": len(rows), "posts": rows}

    async def resolve(_w=None):
        return "ws1"

    async def stamp(payload, wid, **_):
        return payload

    monkeypatch.setattr(nextjs_client, "create_drafts", create_drafts)
    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    return sent


async def test_a_story_with_three_files_is_three_stories_in_order(monkeypatch):
    sent = _route(monkeypatch)
    result = await server.create_post(
        text="", account_id="ig1", media_urls=FRAMES, platform_options={"publishType": "story"},
        scheduled_for="2026-11-12T09:00:00+00:00",
    )
    assert result["success"] is True and result["createdCount"] == 3
    by_media = {call["media_urls"][0]: call for call in sent}
    assert len(sent) == 3 and set(by_media) == set(FRAMES)
    assert {call["campaign_id"] for call in sent} == {result["campaignId"]}
    assert [by_media[url]["scheduled_for"] for url in FRAMES] == [
        "2026-11-12T09:00:00+00:00", "2026-11-12T09:01:00+00:00", "2026-11-12T09:02:00+00:00",
    ]
    (story_set,) = result["storySets"]
    assert story_set["postIds"] == result["postIds"]
    assert [s["scheduled_for"] for s in story_set["schedules"]] == [
        "2026-11-12T09:00:00+00:00", "2026-11-12T09:01:00+00:00", "2026-11-12T09:02:00+00:00",
    ]
    assert "schedule_post(schedules=...)" in result["nextStep"]


async def test_a_single_file_story_keeps_the_single_draft(monkeypatch):
    sent = _route(monkeypatch)
    result = await server.create_post(
        text="", account_id="ig1", media_urls=FRAMES[:1], platform_options={"publishType": "story"},
    )
    assert len(sent) == 1 and result["postId"] == "p1" and "storySets" not in result


async def test_a_carousel_is_not_split(monkeypatch):
    sent = _route(monkeypatch)
    result = await server.create_post(text="Three photos", account_id="ig1", media_urls=FRAMES)
    assert len(sent) == 1 and sent[0]["media_urls"] == FRAMES and "storySets" not in result


async def test_too_many_frames_is_refused_before_any_draft(monkeypatch):
    sent = _route(monkeypatch)
    result = await server.create_post(
        text="", account_id="ig1", media_urls=[LIB.format(n) for n in range(11)],
        platform_options={"publishType": "story"},
    )
    assert result["error"] == "too_many_story_frames" and sent == []


async def test_posts_entry_story_fans_out_beside_a_plain_entry(monkeypatch):
    sent = _route(monkeypatch)
    result = await server.create_post(
        posts=[
            {"account_id": "li1", "text": "Three photos from the launch"},
            {"account_id": "ig1", "text": "", "platform_options": {"publishType": "stories"}},
        ],
        media_urls=FRAMES,
    )
    plain = [c for c in sent if c["specs"][0]["accountId"] == "li1"]
    stories = [c for c in sent if c["specs"][0]["accountId"] == "ig1"]
    assert len(plain) == 1 and plain[0]["media_urls"] == FRAMES
    assert sorted(c["media_urls"][0] for c in stories) == sorted(FRAMES)
    # Two accounts are one post's versions: the frames join its campaign.
    assert {c["campaign_id"] for c in sent} == {result["campaignId"]}
    assert result["createdCount"] == 4 and len(result["storySets"][0]["postIds"]) == 3


async def test_a_story_without_text_or_file_yet_is_a_draft(monkeypatch):
    # #2942: a story whose image was still to come sent no text and no
    # media_urls (the file comes with add_media after) and was refused.
    sent = _route(monkeypatch)
    result = await server.create_post(account_id="ig1", platform_options={"publishType": "story"})
    assert result["postId"] == "p1"
    assert sent[0]["specs"][0]["text"] == ""


async def test_a_post_with_neither_text_nor_media_says_how_to_make_a_story(monkeypatch):
    _route(monkeypatch)
    result = await server.create_post(account_id="ig1")
    assert result["error"] == "text_required"
    assert 'publishType": "story"' in result["message"] and "attach_to_post_ids" in result["message"]
