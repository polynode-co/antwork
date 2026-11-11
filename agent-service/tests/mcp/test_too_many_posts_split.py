"""`too_many_posts` carries the exact split to send instead.

The old message said only "send the rest in another call", and the AI had
to count.
"""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.mcp import server


def test_entries_get_the_sizes_and_ranges_of_each_call():
    out = server._too_many_posts(list(range(40)), 25, "posts")
    assert out["error"] == "too_many_posts"
    assert (out["limit"], out["sent"], out["split"]) == (25, 40, [25, 15])
    assert "posts 1-25, then 26-40" in out["message"]
    assert "batches" not in out


def test_ids_come_back_already_batched():
    ids = [f"p{i}" for i in range(23)]
    out = server._too_many_posts(ids, 10, "post_ids", ids=True)
    assert out["split"] == [10, 10, 3]
    assert out["batches"] == [ids[:10], ids[10:20], ids[20:]]
    assert "post_ids 1-10, then 11-20, then 21-23" in out["message"]


def test_create_post_refusal_states_the_split():
    posts = [{"account_id": "a", "text": f"t{i}"} for i in range(30)]
    out = asyncio.run(server._create_posts("ws1", posts, campaign_id=None, media_urls=None, scheduled_for=None))
    assert out["split"] == [25, 5]


def test_a_large_campaign_hands_back_every_id_in_batches_of_ten():
    listed = [{"id": f"post-{i}"} for i in range(25)]
    with patch.object(server, "get_workspace_posts", return_value=listed) as read:
        out = asyncio.run(server._resolve_campaign_targets("ws1", None, "camp-big"))
    assert read.call_args.kwargs["limit"] == server._MAX_CAMPAIGN_LISTED
    assert out["split"] == [10, 10, 5]
    assert out["batches"][2] == ["post-20", "post-21", "post-22", "post-23", "post-24"]
    assert "campaign's posts" in out["message"]
