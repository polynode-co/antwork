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


FB_MIX_MESSAGE = (
    "Facebook posts take photos or one video, not both. Remove the video or the photos."
)


class TestFacebookPhotosOrOneVideo:
    """A Facebook feed post is photos or one video. The publisher used to send
    the video and drop the photos with no error; the web app now refuses it in
    the composer, posts/create and the publisher, and so does this guard."""

    def test_photos_and_a_video_is_blocked(self):
        err = rules.check_media_for_publish("facebook", [IMAGE, VIDEO, IMAGE])
        assert err["error"] == "unsupported_media"
        assert err["mediaMix"] == "photos_and_video"
        assert err["message"] == FB_MIX_MESSAGE
        assert err["videoCount"] == 1 and err["photoCount"] == 2

    def test_a_gif_counts_as_a_photo(self):
        # A GIF on Facebook is already refused as unsupported; either way it
        # never publishes alongside a video.
        assert rules.check_media_for_publish("facebook", [GIF, VIDEO]) is not None

    def test_two_videos_are_blocked(self):
        err = rules.check_media_for_publish("facebook", [VIDEO, FIREBASE_VIDEO])
        assert err["error"] == "unsupported_media"
        assert err["mediaMix"] == "multiple_videos"
        assert "2 videos" in err["message"]

    def test_photos_only_is_fine(self):
        assert rules.check_media_for_publish("facebook", [IMAGE] * 10) is None

    def test_one_video_is_fine(self):
        assert rules.check_media_for_publish("facebook", [FIREBASE_VIDEO]) is None

    def test_library_type_counts_for_extensionless_urls(self):
        bare = "https://cdn.test/media/abc"
        err = rules.check_media_for_publish("facebook", [IMAGE, bare], {bare: "video"})
        assert err["mediaMix"] == "photos_and_video"

    def test_other_platforms_are_untouched(self):
        # Instagram and Threads carousels mix; the rest stay informational.
        assert rules.check_media_for_publish("instagram", [IMAGE, VIDEO]) is None
        assert rules.check_media_for_publish("threads", [IMAGE, VIDEO]) is None
        assert rules.check_media_for_publish("linkedin", [IMAGE, VIDEO]) is None

    def test_draft_notice_carries_it(self):
        notice = rules.draft_media_notice("facebook", [IMAGE, VIDEO])
        assert notice["blocksPublish"] is True
        assert notice["message"] == FB_MIX_MESSAGE


class TestVideoDuration:
    """Length caps, from the duration recorded on the media doc at upload.

    The failure this closes: a prd user attached a 4:23 clip to a YouTube
    Shorts post on 2026-08-30. Nothing measured it until the Cloud Task had
    downloaded the file, so the refusal arrived as a failed post minutes after
    they had gone.
    """

    @pytest.mark.parametrize("seconds,expected", [
        (30, "30s"),
        (59.4, "59s"),
        (60, "1:00"),
        (140, "2:20"),
        (263, "4:23"),
    ])
    def test_format_duration(self, seconds, expected):
        assert rules.format_duration(seconds) == expected

    def test_over_the_cap_is_refused(self):
        # X: 140s.
        problem = rules.check_media_for_publish("x", [VIDEO], None, {VIDEO: 263})
        assert problem is not None
        assert problem["error"] == "video_too_long"
        assert "4:23" in problem["message"]
        assert "2:20" in problem["message"]
        assert problem["maxDurationSeconds"] == 140
        assert problem["mediaUrl"] == VIDEO

    def test_longer_than_a_short_is_no_longer_a_refusal(self):
        # This asserted 180s for as long as YouTube meant Shorts here. Three
        # minutes is where YouTube stops CLASSIFYING an upload as a Short, not
        # a limit on uploading, and long-form is supported now. The boundary
        # still exists — it decides the #Shorts treatment — but it is
        # shortsMaxDurationSeconds, not the cap that refuses a video.
        assert rules.check_media_for_publish("youtube", [VIDEO], None, {VIDEO: 263}) is None

    def test_under_the_cap_passes(self):
        assert rules.check_media_for_publish("youtube", [VIDEO], None, {VIDEO: 120}) is None

    def test_one_second_of_slack(self):
        # Container durations carry rounding; refusing 140.5s against a 140s cap
        # would be our arithmetic, not X's rule.
        assert rules.check_duration_seconds("x", 140.5) is None
        assert rules.check_duration_seconds("x", 142) is not None

    def test_unmeasured_video_never_blocks(self):
        # THE important case. A duration we could not read must fall through to
        # the publisher's own check rather than becoming a refusal.
        assert rules.check_media_for_publish("youtube", [VIDEO], None, {}) is None
        assert rules.check_media_for_publish("youtube", [VIDEO], None, None) is None
        assert rules.check_duration_seconds("youtube", None) is None
        assert rules.check_duration_seconds("youtube", 0) is None
        assert rules.check_duration_seconds("youtube", float("inf")) is None

    def test_platform_without_a_cap_ignores_duration(self):
        # LinkedIn's video spec has maxDurationSeconds, X's is 140 — but a
        # platform whose spec carries none must never refuse on length.
        assert rules.PLATFORM_MEDIA_RULES["facebook"]["maxVideoSeconds"] == 1200
        assert rules.check_duration_seconds("facebook", 600) is None

    def test_caps_come_from_the_shared_rules_file(self):
        # Not hand-copied. If platform-rules.json moves, these move with it.
        # YouTube's own ceiling, twelve hours — not the Shorts boundary that
        # used to wear this field's name.
        assert rules.PLATFORM_MEDIA_RULES["youtube"]["maxVideoSeconds"] == 43200
        assert rules.PLATFORM_MEDIA_RULES["x"]["maxVideoSeconds"] == 140
        assert rules.PLATFORM_MEDIA_RULES["linkedin"]["maxVideoSeconds"] == 1800

    def test_duration_is_checked_after_the_type_problems(self):
        # A post carrying both a PDF Threads cannot render and an over-long
        # video reports the PDF: trimming the clip would not make it
        # publishable, so the length is not the thing to say first. (X is not
        # the example here — it carries a `document` spec because its publisher
        # renders PDF pages to PNG.)
        problem = rules.check_media_for_publish("threads", [PDF, VIDEO], None, {VIDEO: 900})
        assert problem is not None
        assert problem["error"] == "unsupported_media"

    def test_only_videos_are_measured(self):
        # A duration recorded against an image (it should not be, but the map is
        # keyed by URL) must not be read as a video length.
        assert rules.check_media_for_publish("instagram", [IMAGE], None, {IMAGE: 99999}) is None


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

    def test_tiktok_refusal_points_at_the_settings_link(self):
        err = rules.check_platform_settings_for_publish("tiktok", self._post(), "https://s")
        assert err["settingsUrl"] == "https://s"
        assert "`settingsUrl`" in err["howToFix"]
        assert "card" not in err["howToFix"].lower()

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

    @pytest.mark.parametrize("text", [None, "", "   "])
    def test_tiktok_publishes_without_a_caption(self, text):
        assert rules.check_text_for_publish("tiktok", text) is None
        assert rules.check_text_for_publish("TikTok", text) is None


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

    def test_an_explicit_title_silences_it(self):
        # The notice quotes a title the post will supposedly get. Once the post
        # carries its own, that quote is a wrong prediction — and a specific
        # one, which is worse than saying nothing: a user who believes it
        # rewrites the opening of their post for no reason.
        text = "A" * 150
        assert rules.derived_title_notice("youtube", text) is not None
        assert rules.derived_title_notice("youtube", text, has_explicit_title=True) is None

    def test_the_flag_defaults_to_off(self):
        # Every existing caller passes two arguments and must keep warning.
        assert rules.derived_title_notice("youtube", "A" * 150) is not None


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


class TestDraftSettingsNotice:
    """The TikTok audience requirement is said when drafting, not on the refusal."""

    def test_a_tiktok_draft_without_an_audience_says_so(self):
        notice = rules.draft_settings_notice("tiktok", {"accountId": "acc-1"})
        assert notice["setting"] == "privacyLevel"
        assert notice["blocksPublish"] is True
        assert "`settingsUrl`" in notice["howToFix"]
        assert "card" not in notice["howToFix"].lower()

    def test_the_draft_notice_carries_the_settings_link(self):
        notice = rules.draft_settings_notice("tiktok", {"accountId": "acc-1"}, "https://s")
        assert notice["settingsUrl"] == "https://s"

    def test_a_tiktok_draft_with_an_audience_says_nothing(self):
        post = {"accountId": "acc-1", "platformMetadata": {"acc-1": {"privacyLevel": "SELF_ONLY"}}}
        assert rules.draft_settings_notice("tiktok", post) is None

    @pytest.mark.parametrize("platform", ["x", "linkedin", "instagram", "youtube", "pinterest"])
    def test_other_platforms_say_nothing(self, platform):
        assert rules.draft_settings_notice(platform, {"accountId": "acc-1"}) is None


class TestLinkedInPdfAlone:
    """A LinkedIn PDF carousel publishes the document alone, so photos or a
    video beside it were dropped with no error. Same rule as media-specs.ts."""

    PDF = "https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fw%2Fmedia%2Fdeck.pdf?alt=media"

    def test_pdf_with_photos_is_blocked(self):
        err = rules.check_media_for_publish("linkedin", [self.PDF, IMAGE])
        assert err["error"] == "unsupported_media"
        assert err["mediaMix"] == "document_and_media"
        assert err["message"] == (
            "LinkedIn posts take a PDF on its own, not with photos or a video. "
            "Remove the PDF or the other media."
        )

    def test_pdf_with_a_video_is_blocked(self):
        err = rules.check_media_for_publish("linkedin", [FIREBASE_VIDEO, self.PDF])
        assert err["mediaMix"] == "document_and_media"

    def test_pdf_alone_and_photos_alone_are_fine(self):
        assert rules.check_media_for_publish("linkedin", [self.PDF]) is None
        assert rules.check_media_for_publish("linkedin", [IMAGE, IMAGE]) is None

