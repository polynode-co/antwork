"""get_performance(campaign_id=...) and `versions`: where a post with a version per network did best (#3044).

The ranking is Next.js's (`src/lib/metrics/version-comparison.ts`, tested in
`test/unit/version-comparison.test.ts`); here, that the tool asks for it,
passes it through, and refuses what does not make sense.
"""

from __future__ import annotations

import copy

from app.mcp import nextjs_client, server

VERSIONS = {
    "workspaceId": "ws1",
    "campaignId": "c1",
    "versions": {
        "campaignId": "c1",
        "versionCount": 2,
        "rankedBy": "engagement",
        "comparedOn": ["likes", "comments"],
        "versions": [
            {"postId": "yt", "platform": "youtube", "score": 42, "rank": 1, "share": 79.2},
            {"postId": "tt", "platform": "tiktok", "score": 11, "rank": 2, "share": 20.8},
        ],
        "winner": {"postId": "yt", "platform": "youtube", "accountId": "a1", "score": 42},
        "runnerUp": {"postId": "tt", "platform": "tiktok", "accountId": "a2", "score": 11},
        "ratio": 3.8,
        "tie": False,
        "leaders": [],
        "summary": "Did best on youtube: 42 likes + comments, 3.8x tiktok (11), the runner-up.",
    },
}


def _env(monkeypatch, answer=None):
    seen: dict = {}

    async def resolve(_w=None):
        return "ws1"

    async def stamp(payload, _wid, **_):
        return {**payload, "stamped": True}

    def compare(wid, **kwargs):
        seen.update(wid=wid, **kwargs)
        if isinstance(answer, Exception):
            raise answer
        return copy.deepcopy(VERSIONS)

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    monkeypatch.setattr(server, "_stamp_connections", stamp)
    monkeypatch.setattr(nextjs_client, "version_comparison", compare)
    return seen


async def test_campaign_id_returns_the_versions_ranked(monkeypatch):
    seen = _env(monkeypatch)
    result = await server.get_performance(campaign_id="c1")
    assert seen["wid"] == "ws1" and seen["campaign_id"] == "c1"
    assert result["versions"]["winner"]["platform"] == "youtube"
    assert result["versions"]["ratio"] == 3.8
    assert result["stamped"] is True


async def test_campaign_id_with_format_is_refused(monkeypatch):
    _env(monkeypatch)
    result = await server.get_performance(campaign_id="c1", format="table")
    assert result["error"] == "invalid_arguments"


async def test_an_unknown_campaign_is_post_not_found(monkeypatch):
    _env(monkeypatch, nextjs_client.InternalRefusal({"error": "post_not_found"}))
    result = await server.get_performance(campaign_id="nope")
    assert result["error"] == "Post not found."


def test_the_client_posts_campaign_id_to_the_engagement_history_route(monkeypatch):
    sent = []
    monkeypatch.setattr(
        nextjs_client, "_call", lambda url, payload, *, timeout=30: sent.append((url, payload)) or {}
    )
    nextjs_client.version_comparison("ws1", actor_id="u1", campaign_id="c1")
    url, payload = sent[0]
    assert url.endswith("/api/internal/workspace/ws1/engagement-history")
    assert payload == {"actorId": "u1", "campaignId": "c1"}


def test_the_tool_schema_takes_campaign_id_and_names_network_wins():
    doc = server.get_performance.__doc__ or ""
    assert "networkWins" in doc and "campaign_id" in doc and "versions" in doc
