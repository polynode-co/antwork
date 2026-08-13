"""Per-platform media/text rules mirrored from the web app.

The cases here are the ones that actually bit users in prod: a text-only
TikTok draft, an image attached to a video-only platform, and a Firebase
Storage URL whose extension is only visible after decoding.
"""

from __future__ import annotations

import pytest

from app.mcp import platform_rules as rules

VIDEO = "https://storage.googleapis.com/ws/clip.mp4"
IMAGE = "https://storage.googleapis.com/ws/photo.jpg"
GIF = "https://storage.googleapis.com/ws/loop.gif"
PDF = "https://storage.googleapis.com/ws/deck.pdf"
# Firebase download URL: the real path is percent-encoded after /o/ and the
# extension is invisible without decoding it.
FIREBASE_VIDEO = (
    "https://firebasestorage.googleapis.com/v0/b/antwork.appspot.com/o/"
    "workspaces%2Fws1%2Fmedia%2Fclip.mp4?alt=media&token=abc-123"
)


class TestDetectMediaType:
    @pytest.mark.parametrize("url,expected", [
        (VIDEO, "video"),
        (IMAGE, "image"),
        (GIF, "gif"),
        (PDF, "document"),
        (FIREBASE_VIDEO, "video"),
        ("https://example.com/no-extension", None),
        ("", None),
    ])
    def test_classification(self, url, expected):
        assert rules.detect_media_type(url) == expected

    def test_query_string_does_not_hide_the_extension(self):
        assert rules.detect_media_type(f"{IMAGE}?w=100&h=100") == "image"

    def test_avif_is_an_image(self):
        # No platform accepts AVIF natively — the web app transcodes it. If we
        # left it unclassified here, the publish guard would read "no image
        # attached" and refuse an Instagram post that has one.
        assert rules.detect_media_type("https://storage.googleapis.com/ws/shot.avif") == "image"

    def test_avif_satisfies_an_image_requirement(self):
        assert rules.check_media_for_publish("instagram", ["https://s/ws/shot.avif"]) is None


class TestVideoOnlyPlatforms:
    @pytest.mark.parametrize("platform", ["tiktok", "youtube"])
    def test_no_media_is_blocked(self, platform):
        err = rules.check_media_for_publish(platform, [])
        assert err["error"] == "media_required"
        assert err["requiredMedia"] == "video"

    @pytest.mark.parametrize("platform", ["tiktok", "youtube"])
    def test_image_alone_does_not_satisfy(self, platform):
        # The web app's posts/create route would let this through (it only
        # checks presence) but the publisher rejects it and the compose bar
        # blocks it. We follow the compose bar.
        err = rules.check_media_for_publish(platform, [IMAGE])
        assert err["error"] == "media_required"

    @pytest.mark.parametrize("platform", ["tiktok", "youtube"])
    def test_video_passes(self, platform):
        assert rules.check_media_for_publish(platform, [VIDEO]) is None

    def test_firebase_url_video_passes(self):
        assert rules.check_media_for_publish("tiktok", [FIREBASE_VIDEO]) is None


class TestImageOrVideoPlatforms:
    @pytest.mark.parametrize("platform", ["instagram", "pinterest"])
    def test_no_media_is_blocked(self, platform):
        err = rules.check_media_for_publish(platform, [])
        assert err["error"] == "media_required"
        assert err["requiredMedia"] == "media"

    @pytest.mark.parametrize("platform", ["instagram", "pinterest"])
    @pytest.mark.parametrize("url", [IMAGE, VIDEO])
    def test_either_kind_passes(self, platform, url):
        assert rules.check_media_for_publish(platform, [url]) is None

    def test_gif_counts_as_an_image_but_is_unsupported(self):
        # hasImageMedia in the compose bar matches .gif, so it satisfies the
        # requirement — then the unsupported-type check (which Instagram has no
        # gif spec for) rejects it, exactly as posts/create does.
        err = rules.check_media_for_publish("instagram", [GIF])
        assert err["error"] == "unsupported_media"


class TestTextOnlyPlatforms:
    @pytest.mark.parametrize("platform", ["x", "linkedin", "facebook", "threads"])
    def test_no_media_is_fine(self, platform):
        assert rules.check_media_for_publish(platform, []) is None


class TestUnsupportedMedia:
    def test_pdf_on_x_is_allowed(self):
        # X has a document spec — publisher renders PDF pages to PNG.
        assert rules.check_media_for_publish("x", [PDF]) is None

    def test_pdf_on_facebook_is_rejected(self):
        err = rules.check_media_for_publish("facebook", [PDF])
        assert err["error"] == "unsupported_media"
        assert err["unsupportedTypes"] == ["document"]

    def test_unknown_url_type_is_ignored(self):
        assert rules.check_media_for_publish("facebook", ["https://x.test/file"]) is None


class TestUnknownPlatform:
    def test_no_rule_invented(self):
        assert rules.check_media_for_publish("myspace", []) is None
        assert rules.media_rules_for("myspace") is None


class TestCountsAreNotEnforced:
    def test_over_max_items_still_passes(self):
        # PLATFORM_SPECS says TikTok maxTotalItems is 1, but the web app never
        # enforces counts (isMediaCountValid is dead code). Parity means we
        # don't either — surfacing it as information is enough.
        assert rules.check_media_for_publish("tiktok", [VIDEO, VIDEO]) is None
        assert rules.media_rules_for("tiktok")["maxMediaItems"] == 1


class TestPlatformSettings:
    """TikTok will not take a post without an audience the creator picked."""

    def _post(self, settings=None, account_id="acc-1"):
        post = {"accountId": account_id, "id": "post-1"}
        if settings is not None:
            post["platformMetadata"] = {account_id: settings}
        return post

    def test_tiktok_without_privacy_is_blocked(self):
        err = rules.check_platform_settings_for_publish("tiktok", self._post())
        assert err["error"] == "tiktok_privacy_required"

    def test_tiktok_with_empty_settings_is_blocked(self):
        err = rules.check_platform_settings_for_publish("tiktok", self._post({}))
        assert err["error"] == "tiktok_privacy_required"

    def test_tiktok_with_privacy_passes(self):
        post = self._post({"privacyLevel": "SELF_ONLY"})
        assert rules.check_platform_settings_for_publish("tiktok", post) is None

    def test_settings_are_read_per_account(self):
        # platformMetadata is keyed by social-account doc ID, so another
        # account's choice must not satisfy this one.
        post = {
            "accountId": "acc-1",
            "platformMetadata": {"acc-2": {"privacyLevel": "PUBLIC_TO_EVERYONE"}},
        }
        err = rules.check_platform_settings_for_publish("tiktok", post)
        assert err["error"] == "tiktok_privacy_required"

    @pytest.mark.parametrize("platform", ["x", "linkedin", "instagram", "youtube", "pinterest"])
    def test_other_platforms_need_nothing(self, platform):
        assert rules.check_platform_settings_for_publish(platform, self._post()) is None


class TestTextRequired:
    @pytest.mark.parametrize("text", [None, "", "   ", "\n\t"])
    def test_empty_text_is_blocked(self, text):
        err = rules.check_text_for_publish("linkedin", text)
        assert err["error"] == "text_required"

    def test_text_passes(self):
        assert rules.check_text_for_publish("linkedin", "hello") is None


class TestDerivedTitle:
    def test_youtube_long_post_warns_and_quotes_the_title(self):
        text = "A" * 150
        notice = rules.derived_title_notice("youtube", text)
        assert notice["titleLimit"] == 100
        assert notice["derivedTitle"] == "A" * 100

    def test_youtube_short_post_is_silent(self):
        assert rules.derived_title_notice("youtube", "Short one") is None

    def test_exactly_at_the_limit_is_silent(self):
        assert rules.derived_title_notice("youtube", "A" * 100) is None

    @pytest.mark.parametrize("platform", ["x", "linkedin", "tiktok", "pinterest", "instagram"])
    def test_platforms_without_a_derived_title_are_silent(self, platform):
        # Pinterest and TikTok have title fields, but neither is carved out of
        # the post body — Pinterest's comes from platformMetadata, TikTok's IS
        # the caption.
        assert rules.derived_title_notice(platform, "A" * 500) is None


class TestClassifyMedia:
    def test_extension_wins(self):
        assert rules.classify_media(VIDEO, {VIDEO: "image"}) == "video"

    def test_falls_back_to_the_recorded_type(self):
        url = "https://storage.googleapis.com/ws/opaque-object"
        assert rules.classify_media(url) is None
        assert rules.classify_media(url, {url: "video"}) == "video"

    def test_unrecognised_recorded_type_is_ignored(self):
        url = "https://storage.googleapis.com/ws/opaque-object"
        assert rules.classify_media(url, {url: "spreadsheet"}) is None

    def test_extensionless_video_satisfies_tiktok(self):
        # The false refusal this exists to fix. A "requires video" platform
        # cannot be satisfied by a file we failed to classify, so without the
        # library's recorded type the guard blocks a post that has a real video
        # attached — the worst outcome a guard can produce.
        url = "https://storage.googleapis.com/ws/opaque-object"
        assert rules.check_media_for_publish("tiktok", [url])["error"] == "media_required"
        assert rules.check_media_for_publish("tiktok", [url], {url: "video"}) is None
        # And the fallback does not wave everything through — an image is still
        # an image.
        assert rules.check_media_for_publish("tiktok", [url], {url: "image"})["error"] == "media_required"


class TestMediaRulesPayload:
    def test_shape(self):
        payload = rules.media_rules_for("tiktok")
        assert payload["mediaRequired"] is True
        assert payload["requiredMedia"] == "video"
        assert payload["supportedMedia"] == ["video"]

    def test_limits_are_surfaced(self):
        payload = rules.media_rules_for("facebook")
        assert payload["limits"]["image"]["maxSize"] == "4 MB"
        assert ".mp4" in payload["limits"]["video"]["formats"]
        assert payload["limits"]["video"]["maxDurationSeconds"] == 1200

    def test_instagram_limits_show_jpeg_only(self):
        payload = rules.media_rules_for("instagram")
        assert payload["limits"]["image"]["formats"] == [".jpg", ".jpeg"]

    def test_optional_platform(self):
        payload = rules.media_rules_for("linkedin")
        assert payload["mediaRequired"] is False
        assert payload["requiredMedia"] is None


class TestDraftNotice:
    def test_video_platform_draft_gets_a_notice(self):
        notice = rules.draft_media_notice("tiktok", [])
        assert notice["mediaRequirement"] == "video"
        assert notice["blocksPublish"] is True

    def test_text_platform_draft_is_clean(self):
        assert rules.draft_media_notice("linkedin", []) is None
