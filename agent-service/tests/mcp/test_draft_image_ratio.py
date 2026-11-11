"""create_post says when a draft's image breaks its platform's ratio (#2694).

The drafts route checks the files as the send does and returns the refusal as
`publishBlocker`; the tool passes it on and offers no "ready to send" next step.
"""

from __future__ import annotations

from app.mcp import server

BLOCKER = {
    "error": "image_aspect_ratio",
    "platform": "instagram",
    "message": "This image is 1080 x 1920 pixels, and Instagram feed posts take images between 4:5 and 1.91:1.",
    "allowedRatio": "4:5 to 1.91:1",
}


def _row(**extra):
    return {"postId": "p1", "text": "hi", "accountId": "a1", "platform": "instagram", **extra}


def test_a_draft_with_a_refused_image_carries_the_blocker_and_no_send_step():
    result = server._draft_result_from_row(
        "ws-a",
        _row(publishBlocker=BLOCKER, blocked=True),
        spec={},
        scheduled_for=None,
        campaign_id=None,
        media_urls=["https://firebasestorage.googleapis.com/v0/b/x/o/tall.jpg"],
        needs_reconnect=[],
    )
    assert result["publishBlocker"] == BLOCKER
    assert "nextStep" not in result


def test_a_draft_without_one_keeps_its_send_step():
    result = server._draft_result_from_row(
        "ws-a", _row(blocked=False), spec={}, scheduled_for=None, campaign_id=None, media_urls=None, needs_reconnect=[]
    )
    assert "publishBlocker" not in result
    assert result["nextStep"]
