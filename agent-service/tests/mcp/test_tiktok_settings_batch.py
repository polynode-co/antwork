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


USE_LAST = {"useLast": True, "userConsented": True}


def test_use_last_passes_through_for_one_post_and_keyed():
    assert _tiktok_settings_by_post(USE_LAST, ["p1"]) == {"byPost": {"p1": USE_LAST}}
    assert _tiktok_settings_by_post({"tt1": USE_LAST}, ["tt1", "tt2"], ["tt1", "tt2"]) == {"byPost": {"tt1": USE_LAST}}


def test_flat_use_last_covers_every_tiktok_post_in_the_batch():
    out = _tiktok_settings_by_post(USE_LAST, ["tt1", "ig1", "tt2"], ["tt1", "tt2"])
    assert out == {"byPost": {"tt1": USE_LAST, "tt2": USE_LAST}}
