"""A media-only platform: ask for the image first, then say how to add it.

On 2026-10-09 a new user drafted several Instagram posts across requests
from Claude and never attached anything. `mediaRequired` reached the model each
time, but it read as a tool recipe for the model, and nothing told it to hand
the user the one action that unblocks the draft. That action is now the post's
`mediaUrl`: the draft in the Antwork composer with the media picker open, on
every client.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest

from app.mcp import platform_rules as rules
from app.mcp import server

WID = "ws-1"
MEDIA_URL = "https://antwork.io/workspace/ws-1/compose?postId=post-1&focus=media"
ACCOUNTS = {
    "acc-ig": {
        "id": "acc-ig",
        "workspaceId": WID,
        "platform": "instagram",
        "accountName": "Ig",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Li",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}


class TestMediaFirstNotice:
    def test_one_post_drafts_without_the_file_a_series_waits(self):
        # #2216: asking for the file before any draft lost first posts.
        notice = rules.media_first_notice("instagram")
        assert notice["requires"] == "media"
        assert "One post saves as a draft without" in notice["message"]
        assert "`list_media`" in notice["message"]
        assert "series of drafts with nothing attached cannot publish" in notice["message"]
        assert "Before drafting" not in notice["message"]
        assert "`mediaUrl`" in notice["howToAdd"]
        assert "add_media" in notice["howToAdd"]


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setattr("app.config.NEXTJS_PUBLIC_URL", "https://antwork.io")
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=lambda **_k: "post-1"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async", side_effect=lambda *a, **k: None),
    ):
        yield


