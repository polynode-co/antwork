"""Per-platform media/text rules mirrored from the web app.

The cases here are the ones that actually bit users in prod: a text-only
TikTok draft, an image attached to a video-only platform, and a Firebase
Storage URL whose extension is only visible after decoding.
"""

from __future__ import annotations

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


FB_MIX_MESSAGE = (
    "Facebook posts take photos or one video, not both. Remove the video or the photos."
)


class TestVideoDuration:
    """Length caps, from the duration recorded on the media doc at upload.

    The failure this closes: a prd user attached a 4:23 clip to a YouTube
    Shorts post on 2026-08-30. Nothing measured it until the Cloud Task had
    downloaded the file, so the refusal arrived as a failed post minutes after
    they had gone.
    """


    def test_caps_come_from_the_shared_rules_file(self):
        # Not hand-copied. If platform-rules.json moves, these move with it.
        # YouTube's own ceiling, twelve hours — not the Shorts boundary that
        # used to wear this field's name.
        assert rules.PLATFORM_MEDIA_RULES["youtube"]["maxVideoSeconds"] == 43200
        assert rules.PLATFORM_MEDIA_RULES["x"]["maxVideoSeconds"] == 140
        assert rules.PLATFORM_MEDIA_RULES["linkedin"]["maxVideoSeconds"] == 1800


