"""`tiktok_settings` routing for publish_post / schedule_post batches.

Agents sent the flat settings with `post_ids` covering one TikTok post and an
Instagram or YouTube one, and got `invalid_arguments` (2026-10-28/29).
"""

from app.mcp.server import _tiktok_settings_by_post

SETTINGS = {"privacyLevel": "PUBLIC_TO_EVERYONE", "userConsented": True}


def test_single_post_takes_flat_settings():
    assert _tiktok_settings_by_post(SETTINGS, ["p1"]) == {"byPost": {"p1": SETTINGS}}


def test_keyed_settings_pass_through():
    keyed = {"p1": SETTINGS}
    assert _tiktok_settings_by_post(keyed, ["p1", "p2"], ["p1"]) == {"byPost": keyed}


def test_mixed_batch_with_one_tiktok_post_takes_flat_settings():
    out = _tiktok_settings_by_post(SETTINGS, ["ig1", "tt1", "yt1"], ["tt1"])
    assert out == {"byPost": {"tt1": SETTINGS}}


def test_two_tiktok_posts_need_keyed_settings_and_name_them():
    out = _tiktok_settings_by_post(SETTINGS, ["tt1", "tt2", "ig1"], ["tt1", "tt2"])
    assert out["error"] == "invalid_arguments"
    assert "tt1, tt2" in out["message"]


def test_no_settings_is_empty():
    assert _tiktok_settings_by_post(None, ["p1", "p2"], ["p1"]) == {}
