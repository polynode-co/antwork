"""Upload ceilings come from one place, and each path's cap is one it can carry.

The web takes images to 10 MB and video/PDF to 1 GB. The MCP paths had their
own numbers: the post card capped video at 100 MB, though it sends the file
base64 through a tool call that the transport refuses past 30 MiB, so 22-100 MB
files were accepted by the card and then failed with HTTP 413. The link fetch
also stopped at 100 MB, which is right for a path that holds the whole file in
memory, but its refusal said "ask for a smaller version" when the signed-URL
path and the web's Media page both take 1 GB.
"""

from __future__ import annotations

import json
from pathlib import Path

from app.main import MCP_MAX_REQUEST_BODY_BYTES
from app.mcp import server
from app.storage import firebase_storage
from app.storage.firebase_storage import UrlUploadFailure

_MIRROR = Path(server.__file__).with_name("platform_rules.json")
_APPS_LIMITS = Path(server.__file__).parent / "apps" / "_shared" / "upload-limits.ts"
LIMITS = json.loads(_MIRROR.read_text())["uploadLimits"]


def test_the_store_caps_are_the_shared_ones():
    assert firebase_storage.upload_size_cap_for_mime("image/png") == LIMITS["imageBytes"]
    assert firebase_storage.upload_size_cap_for_mime("video/mp4") == LIMITS["videoPdfBytes"]
    assert firebase_storage.upload_size_cap_for_mime("application/pdf") == LIMITS["videoPdfBytes"]
    assert LIMITS["imageBytes"] == 10 * 1024 * 1024
    assert LIMITS["videoPdfBytes"] == 1024 * 1024 * 1024


def test_the_link_fetch_cap_is_the_shared_one():
    assert firebase_storage._UPLOAD_MAX_BYTES == LIMITS["urlFetchBytes"]
    assert firebase_storage._IMAGE_MAX_BYTES == LIMITS["imageBytes"]


def test_the_post_cards_inline_cap_fits_the_transport():
    # base64 is 4/3 of the file, plus the JSON-RPC envelope.
    on_the_wire = LIMITS["inlineBytes"] * 4 // 3 + 64 * 1024
    assert on_the_wire < MCP_MAX_REQUEST_BODY_BYTES
    assert LIMITS["imageBytes"] <= LIMITS["inlineBytes"], "the card must carry a max-size image"


def test_the_post_card_reads_the_generated_limits():
    generated = _APPS_LIMITS.read_text()
    for key, value in LIMITS.items():
        assert f"  {key}: {value}," in generated, key
    card = (_APPS_LIMITS.parent / "post-card.ts").read_text()
    assert 'from "./upload-limits"' in card
    assert "100 * 1024 * 1024" not in card


async def _too_large_message(failure: UrlUploadFailure) -> str:
    return server._url_upload_failure_response(failure)["error"]


async def test_a_too_large_link_points_to_the_paths_that_take_it():
    msg = await _too_large_message(
        UrlUploadFailure("too_large", size=300 * 1024 * 1024, max_size=LIMITS["urlFetchBytes"])
    )
    assert "request_upload_url" in msg
    assert "Media page" in msg
    assert "1 GB" in msg
    assert "smaller version" not in msg
