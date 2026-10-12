"""The MCP transport accepts the uploads the post card advertises.

mcp 2.x caps request bodies at 4 MiB by default. The post card's "Add media"
sends files base64-encoded through `upload_media_inline`, so any image over
about 3 MB was refused with HTTP 413 while the card says images up to 10 MB are
fine (agent logs, 2026-10-08 and 2026-10-11).
"""

from app.main import MCP_MAX_REQUEST_BODY_BYTES
from app.mcp.server import mcp as mcp_server

TEN_MB_IMAGE_ON_THE_WIRE = (10 * 1024 * 1024) * 4 // 3 + 64 * 1024  # base64 + JSON envelope
CLOUD_RUN_REQUEST_CEILING = 32 * 1024 * 1024


def test_the_session_manager_uses_our_limit_not_the_sdk_default():
    assert mcp_server.session_manager.max_request_body_size == MCP_MAX_REQUEST_BODY_BYTES


def test_a_10_mb_image_fits():
    assert MCP_MAX_REQUEST_BODY_BYTES > TEN_MB_IMAGE_ON_THE_WIRE


def test_the_limit_stays_under_cloud_runs_ceiling():
    # Above 32 MiB Cloud Run refuses the request before it reaches us, so a
    # bigger number here would only promise something the platform won't deliver.
    assert MCP_MAX_REQUEST_BODY_BYTES < CLOUD_RUN_REQUEST_CEILING
