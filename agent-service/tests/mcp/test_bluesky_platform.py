"""The MCP surface accepts Bluesky as a ninth platform.

Everything the agent knows about a platform comes from the shared rules file
(`platform_rules.json`, generated from the web app's), so most of this is a
check that the rules reached the Python side intact and that the tools read
them: the platform is valid, its 300 counts graphemes, its media rules refuse
what the publisher refuses, and its connect link is handed out.
"""

from __future__ import annotations

from app.mcp import drafting_performance, platform_rules, server

STORAGE = "https://firebasestorage.googleapis.com/v0/b/bucket/o/{}?alt=media&token=t"


def _media(name: str) -> str:
    return STORAGE.format(f"workspaces%2Fws%2Fmedia%2F{name}")


def test_bluesky_is_a_valid_platform():
    assert "bluesky" in server.VALID_PLATFORMS
    assert platform_rules.PLATFORM_MEDIA_RULES["bluesky"]["displayName"] == "Bluesky"


def test_char_limit_info_counts_graphemes():
    family = "\U0001F468‍\U0001F469‍\U0001F467‍\U0001F466"
    info = server._char_limit_info("bluesky", family * 300)
    assert info["characterLimit"] == 300
    assert info["characterCount"] == 300
    assert "overLimit" not in info

    over = server._char_limit_info("bluesky", "a" * 301)
    assert over["overLimit"] is True


def test_text_only_bluesky_posts_need_no_media():
    assert platform_rules.check_media_for_publish("bluesky", []) is None
    assert platform_rules.media_first_notice("bluesky") is None


def test_images_and_video_together_are_refused():
    problem = platform_rules.check_media_for_publish("bluesky", [_media("a.jpg"), _media("b.mp4")])
    assert problem is not None
    assert problem["error"] == "unsupported_media"
    assert problem["mediaMix"] == "photos_and_video"


def test_one_video_and_four_images_are_accepted():
    assert platform_rules.check_media_for_publish("bluesky", [_media("clip.mp4")]) is None
    images = [_media(f"{i}.jpg") for i in range(4)]
    assert platform_rules.check_media_for_publish("bluesky", images) is None


def test_a_pdf_is_refused():
    problem = platform_rules.check_media_for_publish("bluesky", [_media("deck.pdf")])
    assert problem is not None and problem["error"] == "unsupported_media"


def test_video_longer_than_three_minutes_is_refused():
    url = _media("long.mp4")
    problem = platform_rules.check_media_for_publish("bluesky", [url], durations={url: 200})
    assert problem is not None and problem["error"] == "video_too_long"


def test_media_rules_surface_the_limits():
    rules = platform_rules.media_rules_for("bluesky")
    assert rules is not None
    assert rules["maxMediaItems"] == 4
    assert rules["limits"]["video"]["maxDurationSeconds"] == 180
    assert rules["limits"]["video"]["formats"] == [".mp4"]


def test_daily_caps_cover_bluesky_on_both_tiers():
    assert platform_rules.DAILY_POST_CAPS["free"]["bluesky"] > 0
    assert platform_rules.DAILY_POST_CAPS["paid"]["bluesky"] >= platform_rules.DAILY_POST_CAPS["free"]["bluesky"]


def test_drafting_ranks_bluesky_by_engagement():
    # No views exist on Bluesky to rank by.
    assert drafting_performance.RANKING["bluesky"] == ("engagement",)


def test_instructions_name_the_bluesky_limit():
    assert "Bluesky 300" in server._char_limit_sentence()


async def test_connection_urls_include_bluesky_with_its_requirement(monkeypatch):
    async def _wid(_w):
        return "ws1"

    async def _stamp(result, _wid):
        return result

    monkeypatch.setattr(server, "_resolve_wid", _wid)
    monkeypatch.setattr(server, "_stamp_connections", _stamp)
    monkeypatch.setattr(server, "get_user_id", lambda: "u1")
    monkeypatch.setattr(server, "get_workspace_social_accounts", lambda _w: [])
    monkeypatch.setattr(server, "cache_social_accounts", lambda *_a: None)
    monkeypatch.setattr("app.mcp.connect_token.mint_connect_token", lambda *_a: "tok")

    result = await server.get_connection_urls()

    assert "/connect/bluesky?" in result["connectionUrls"]["bluesky"]
    assert "bluesky" in result["notConnected"]
    assert "app password" in result["requirements"]["bluesky"]
