"""A public TikTok video TikTok took but has not made public yet.

The publish writes `processing: true` on its `platformStatus.tiktok` entry
(no video id, so no link yet). publish_post and schedule_post say it is
processing on TikTok rather than answering a success with no link.
"""

from __future__ import annotations

from app.mcp import server

PUBLISH_ID = "v_pub_file~v2-1.7644444444444444286"


def test_a_processing_tiktok_publish_says_so():
    formatted, urls = server._format_publish_results(
        {"tiktok": {"status": "success", "postId": PUBLISH_ID, "publishId": PUBLISH_ID, "processing": True}},
        ["tiktok"],
    )
    assert formatted["tiktok"]["status"] == "success"
    assert formatted["tiktok"]["processingOnTikTok"] is True
    assert "Processing on TikTok" in formatted["tiktok"]["message"]
    assert "do not publish it again" in formatted["tiktok"]["message"]
    assert urls == []


def test_a_tiktok_publish_with_its_link_is_not_processing():
    url = "https://www.tiktok.com/@/video/7644444444444444286"
    formatted, urls = server._format_publish_results(
        {"tiktok": {"status": "success", "postId": "7644444444444444286", "publishedUrl": url, "processing": True}},
        ["tiktok"],
    )
    assert formatted["tiktok"] == {"status": "success", "url": url}
    assert urls == [url]
