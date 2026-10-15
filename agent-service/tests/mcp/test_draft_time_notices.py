"""Requirements the model must act on are said in the response it reads first.

Two cases from prd on 2026-10-08/09: TikTok drafts that only learned about the
audience setting when schedule_post refused, and
a session that called list_social_accounts again and again waiting on an abandoned
Facebook sign-in.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.mcp import server

WID = "ws-1"
TIKTOK = {
    "id": "acc-tt",
    "workspaceId": WID,
    "platform": "tiktok",
    "accountName": "@antwork",
    "isActive": True,
    "tokenHealthStatus": "healthy",
}


def _patched():
    return (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", return_value="post-1"),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect={"acc-tt": TIKTOK}.get),
        patch.object(server.analytics, "capture_async"),
    )


def _run(coro):
    patches = _patched()
    for p in patches:
        p.start()
    try:
        return asyncio.run(coro)
    finally:
        for p in reversed(patches):
            p.stop()


def test_a_tiktok_draft_says_the_audience_is_still_to_choose():
    result = _run(server.create_post(text="A clip.", account_id="acc-tt"))
    assert result["settingsRequired"]["setting"] == "privacyLevel"


def test_a_tiktok_campaign_row_carries_the_same_notice():
    result = _run(server.create_campaign(variants=[{"account_id": "acc-tt", "text": "A clip."}]))
    row = next(r for r in result["results"] if r.get("accountId") == "acc-tt")
    assert row["settingsRequired"]["setting"] == "privacyLevel"


def test_connection_urls_say_to_wait_for_the_user_not_to_poll():
    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch("app.mcp.connect_token.mint_connect_token", return_value="tok"),
        patch.object(server, "get_workspace_social_accounts", return_value=[]),
        patch.object(server, "cache_social_accounts"),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
    ):
        result = asyncio.run(server.get_connection_urls())
    assert result["nextStep"] == server.CONNECT_WAIT_NEXT_STEP
    assert "loop" in result["nextStep"]
