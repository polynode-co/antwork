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


def test_two_tiktok_posts_without_their_accounts_need_keyed_settings_and_name_them():
    out = _tiktok_settings_by_post(SETTINGS, ["tt1", "tt2", "ig1"], ["tt1", "tt2"])
    assert out["error"] == "invalid_arguments"
    assert "tt1, tt2" in out["message"]


def test_one_answer_covers_every_tiktok_post_of_one_account():
    # #3047: a batch of videos was asked once per video.
    out = _tiktok_settings_by_post(SETTINGS, ["tt1", "ig1", "tt2"], ["tt1", "tt2"], {"tt1": "a1", "tt2": "a1"})
    assert out == {"byPost": {"tt1": SETTINGS, "tt2": SETTINGS}}


def test_one_answer_never_spans_two_tiktok_accounts():
    out = _tiktok_settings_by_post(SETTINGS, ["tt1", "tt2", "tt3"], ["tt1", "tt2", "tt3"], {"tt1": "a1", "tt2": "a2", "tt3": "a1"})
    assert out["error"] == "invalid_arguments"
    assert "2 TikTok accounts" in out["message"]
    assert "tt1, tt3; tt2" in out["message"]


def test_no_settings_is_empty():
    assert _tiktok_settings_by_post(None, ["p1", "p2"], ["p1"]) == {}


USE_LAST = {"useLast": True, "userConsented": True}


def test_use_last_passes_through_for_one_post_and_keyed():
    assert _tiktok_settings_by_post(USE_LAST, ["p1"]) == {"byPost": {"p1": USE_LAST}}
    assert _tiktok_settings_by_post({"tt1": USE_LAST}, ["tt1", "tt2"], ["tt1", "tt2"]) == {"byPost": {"tt1": USE_LAST}}


def test_flat_use_last_covers_every_tiktok_post_in_the_batch():
    out = _tiktok_settings_by_post(USE_LAST, ["tt1", "ig1", "tt2"], ["tt1", "tt2"])
    assert out == {"byPost": {"tt1": USE_LAST, "tt2": USE_LAST}}


USE_LAST_ACROSS = _tiktok_settings_by_post(USE_LAST, ["tt1", "tt2"], ["tt1", "tt2"], {"tt1": "a1", "tt2": "a2"})


def test_flat_use_last_still_covers_two_accounts_each_with_its_own_last_answers():
    assert USE_LAST_ACROSS == {"byPost": {"tt1": USE_LAST, "tt2": USE_LAST}}
