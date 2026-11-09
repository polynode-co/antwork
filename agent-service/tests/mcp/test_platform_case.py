"""Platform keys are lowercase; a display name ("TikTok") from the agent still works.

Until 2026-10-30 `get_post_context(platform="TikTok")` was refused as an invalid
platform, and `list_posts` / `get_performance` passed "TikTok" on to filters
that match the stored lowercase key, so they answered nothing.
"""

from __future__ import annotations

import pytest

from app.mcp import context, nextjs_client, server


@pytest.fixture
def env(monkeypatch):
    async def resolve(_w=None):
        return "ws1"

    monkeypatch.setattr(server, "_resolve_wid", resolve)
    context.set_user_context("u1", ["read"])


def test_norm_platform():
    assert server._norm_platform(" TikTok ") == "tiktok"
    assert server._norm_platform(None) is None


@pytest.mark.parametrize(
    ("given", "key"),
    [
        ("Twitter", "x"),
        ("X (Twitter)", "x"),
        ("IG", "instagram"),
        ("insta", "instagram"),
        ("FB", "facebook"),
        ("YT", "youtube"),
        ("Google Business", "google_business"),
        ("google-business-profile", "google_business"),
        ("GMB", "google_business"),
        ("Tik Tok", "tiktok"),
        ("LinkedIn", "linkedin"),
    ],
)
def test_aliases_map_to_one_platform(given, key):
    assert server._norm_platform(given) == key
    assert key in server.VALID_PLATFORMS


def test_an_unknown_name_passes_through_for_the_refusal():
    assert server._norm_platform("Myspace") == "myspace"


async def test_get_post_context_accepts_a_display_name(monkeypatch, env):
    seen = {}

    async def via_next(wid, *, single_platform, **selection):
        seen.update(single_platform=single_platform, **selection)
        return {"ok": True}

    monkeypatch.setattr(server, "_post_context_via_next", via_next)
    assert await server.get_post_context(platform="TikTok") == {"ok": True}
    assert seen["single_platform"] == "tiktok"
    assert seen["platform"] == "tiktok"


async def test_an_unknown_platform_is_still_refused(env):
    out = await server.get_post_context(platform="Myspace")
    assert "Invalid platforms" in out["error"]


async def test_list_posts_filters_on_the_lowercase_key(monkeypatch, env):
    seen = {}

    async def via_next(wid, **kwargs):
        seen.update(kwargs)
        return {"posts": []}

    monkeypatch.setattr(server, "_list_posts_via_next", via_next)
    await server.list_posts(platform="LinkedIn")
    assert seen["platform"] == "linkedin"


async def test_get_performance_filters_on_the_lowercase_key(monkeypatch, env):
    seen = {}

    def table(wid, *, actor_id, days, limit, platform=None, **_kwargs):
        seen["platform"] = platform
        return {"schema": [], "rows": [], "rowCount": 0, "platformTotals": {}}

    async def passthrough(payload, _wid, **_kwargs):
        return payload

    monkeypatch.setattr(server, "_stamp_connections", passthrough)
    monkeypatch.setattr(server, "_with_first_draft_hint", passthrough)
    monkeypatch.setattr(nextjs_client, "performance_table", table)
    await server.get_performance(platform="Instagram")
    assert seen["platform"] == "instagram"


async def test_fetch_platform_posts_sends_the_lowercase_key(monkeypatch, env):
    seen = {}

    def platform_posts(wid, *, actor_id, **body):
        seen.update(body)
        raise nextjs_client.InternalServerError("stop here", 500)

    monkeypatch.setattr(nextjs_client, "platform_posts", platform_posts)
    await server.fetch_platform_posts(platform="X")
    assert seen["platform"] == "x"


def test_norm_platform_maps_twitter_to_x():
    # "twitter" is X's old name; fetch_platform_posts refused it (prd, 2026-11-04).
    assert server._norm_platform("Twitter") == "x"
    assert server._validate_platforms([server._norm_platform("twitter")]) is None
