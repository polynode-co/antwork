"""Versions of one post — `create_post(variants=[...])`.

Asking for options used to mean the model calling create_post three times, and
every call paints a full post card, so the chat filled with near-identical
cards. One call now drafts every version and returns them together, so the
iframe can show one card with a switcher.

What must hold: each version is still its own independent draft on the same
account (the user keeps one and deletes the rest), they share one campaign so
they can be found as a set, and one version failing does not take the others
with it.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest

from app.mcp import server

WID = "ws-1"

ACCOUNTS = {
    "acc-li": {
        "id": "acc-li",
        "workspaceId": WID,
        "platform": "linkedin",
        "accountName": "Iker on LinkedIn",
        "isActive": True,
        "tokenHealthStatus": "healthy",
    },
}


@pytest.fixture
def drafts():
    written: list[dict] = []

    def _create_draft_post(**kwargs):
        if kwargs["text"] == "boom":
            raise RuntimeError("firestore down")
        written.append(kwargs)
        return f"post-{len(written)}"

    with (
        patch.object(server, "_resolve_wid", side_effect=lambda _w: WID),
        patch.object(server, "create_draft_post", side_effect=_create_draft_post),
        patch.object(server, "get_user_id", return_value="user-1"),
        patch.object(server, "_check_account_health", side_effect=lambda *_a: []),
        patch.object(server, "_stamp_connections", side_effect=lambda payload, *_a, **_k: payload),
        patch("app.firestore.social_accounts.get_social_account", side_effect=ACCOUNTS.get),
        patch.object(server.analytics, "capture_async"),
    ):
        yield written


def _create(**kwargs):
    return asyncio.run(server.create_post(account_id="acc-li", **kwargs))


def test_one_call_drafts_every_version_under_one_campaign(drafts):
    result = _create(text="Hook A", variants=["Hook B", "Hook C"])

    assert [d["text"] for d in drafts] == ["Hook A", "Hook B", "Hook C"]
    assert all(d["account_id"] == "acc-li" for d in drafts)
    campaign = result["campaignId"]
    assert campaign.startswith("camp-")
    assert {d["campaign_id"] for d in drafts} == {campaign}

    assert [v["label"] for v in result["variants"]] == ["A", "B", "C"]
    assert [v["postId"] for v in result["variants"]] == ["post-1", "post-2", "post-3"]
    # Version A is the post the response itself describes.
    assert result["postId"] == "post-1"


def test_keeps_a_campaign_the_model_passed(drafts):
    result = _create(text="A", variants=["B"], campaign_id="camp-given")
    assert {d["campaign_id"] for d in drafts} == {"camp-given"}
    assert result["campaignId"] == "camp-given"


def test_single_draft_is_unchanged(drafts):
    result = _create(text="Just one")
    assert len(drafts) == 1
    assert "variants" not in result
    assert "campaignId" not in result


def test_blank_and_repeated_versions_are_dropped(drafts):
    result = _create(text="Same", variants=["Same", "  ", "Other", "Other"])
    assert [d["text"] for d in drafts] == ["Same", "Other"]
    assert [v["label"] for v in result["variants"]] == ["A", "B"]


def test_more_than_three_alternatives_is_refused_before_writing(drafts):
    result = _create(text="A", variants=["B", "C", "D", "E"])
    assert result["error"] == "too_many_variants"
    assert drafts == []


def test_a_failed_version_does_not_take_the_others(drafts):
    result = _create(text="A", variants=["boom", "C"])
    assert [d["text"] for d in drafts] == ["A", "C"]
    labels = {v["label"]: v for v in result["variants"]}
    assert labels["B"]["error"]
    assert "postId" not in labels["B"]
    assert labels["C"]["postId"] == "post-2"
