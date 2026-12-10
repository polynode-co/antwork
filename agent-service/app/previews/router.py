"""`GET /previews/{token}`: a small JPEG of one published post, for an AI.

An AI checking that a new photo or video is not one the account already
posted needs to look at the old ones, and one in a sandbox may reach only
this host. `fetch_platform_posts`, `get_post` and the REST API's post reads
carry `previewUrl`, a link here with a token Next.js signed
(`app/previews/tokens.py` says what a token may name). This route reads that
one source and answers it as a JPEG at most `PREVIEW_EDGE` pixels on its long
edge:

- a network's preview image (YouTube and TikTok covers, Instagram, Threads,
  Facebook, Pinterest and Bluesky images), fetched through `safe_get` with the
  host list checked on every redirect hop, at most `MAX_SOURCE_BYTES`;
- a library image under the token's workspace, read from the bucket, at most
  `MAX_LIBRARY_IMAGE_BYTES`;
- one frame of a library video, cut by ffmpeg from the file's download URL.

Auth is the token alone, as for `/uploads/{token}`: the AI opening the link is
not the MCP client and has no bearer. `MCPRoutingMiddleware` only intercepts
`/mcp`.

Error tiers: a refused token or a source that is gone or not an image is the
caller's (or the network's) and a log line; a failure reading our own bucket
goes through `logger.exception`.
"""

from __future__ import annotations

import asyncio
import io
import logging
import shutil
import subprocess

import httpx
from fastapi import APIRouter
from fastapi.responses import JSONResponse, Response
from PIL import Image, ImageOps, UnidentifiedImageError

from app.mcp.rate_limit import SlidingWindowLimiter
from app.previews.tokens import PreviewRefused, PreviewSource, is_preview_host, verify_preview_token
from app.storage.firebase_storage import _bucket, download_url, ensure_firebase_token
from app.storage.safe_fetch import BlockedUrl, ResponseTooLarge, safe_get

logger = logging.getLogger(__name__)

router = APIRouter()

#: The long edge of every preview, in pixels.
PREVIEW_EDGE = 640
#: The most a network's preview image may weigh: a thumbnail is far smaller.
MAX_SOURCE_BYTES = 10 * 1024 * 1024
#: The most of a library image read to make one.
MAX_LIBRARY_IMAGE_BYTES = 25 * 1024 * 1024
#: Images larger than this many pixels are not decoded (a decompression bomb).
MAX_PIXELS = 60_000_000
#: How long ffmpeg may take to cut one frame of a library video.
FRAME_TIMEOUT_SECONDS = 25
_ALLOWED_FORMATS = frozenset({"JPEG", "PNG", "WEBP", "GIF", "MPO"})

#: Previews made per workspace per 10 minutes: an AI comparing a feed opens
#: tens of them, never thousands.
preview_limiter = SlidingWindowLimiter(limit=300, window_seconds=600)


class PreviewUnavailable(Exception):
    """The source is gone, too big, or not an image: nothing to show, nobody's defect."""


def to_jpeg(data: bytes) -> bytes:
    """*data* (an image file) as a JPEG at most `PREVIEW_EDGE` on its long edge."""
    try:
        image = Image.open(io.BytesIO(data))
        if image.format not in _ALLOWED_FORMATS:
            raise PreviewUnavailable(f"not an image we read ({image.format})")
        if image.width * image.height > MAX_PIXELS:
            raise PreviewUnavailable("image too large to decode")
        image.seek(0)
        image = ImageOps.exif_transpose(image)
        image.thumbnail((PREVIEW_EDGE, PREVIEW_EDGE))
        if image.mode in ("RGBA", "LA", "P"):
            rgba = image.convert("RGBA")
            flat = Image.new("RGB", rgba.size, (255, 255, 255))
            flat.paste(rgba, mask=rgba.getchannel("A"))
            image = flat
        elif image.mode != "RGB":
            image = image.convert("RGB")
        out = io.BytesIO()
        image.save(out, "JPEG", quality=80, optimize=True)
        return out.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        # error-reporting: log-only — a file that is not a readable image has no preview.
        raise PreviewUnavailable(f"unreadable image: {exc}") from exc


def _remote_preview(url: str) -> bytes:
    try:
        with httpx.Client(timeout=10.0) as client:
            fetched = safe_get(client, url, max_bytes=MAX_SOURCE_BYTES, allow_host=is_preview_host)
    except (BlockedUrl, ResponseTooLarge, httpx.HTTPError) as exc:
        # error-reporting: log-only — the network's CDN refused, moved or timed out.
        raise PreviewUnavailable(f"source not read: {exc}") from exc
    if fetched.status_code != 200:
        raise PreviewUnavailable(f"source answered {fetched.status_code}")
    return to_jpeg(fetched.content)


def _video_frame(url: str) -> bytes:
    """One frame of the video at *url*, a second in (the first, for a shorter one), as JPEG bytes."""
    if not shutil.which("ffmpeg"):
        raise PreviewUnavailable("ffmpeg is not installed")
    for seek in ("1", "0"):
        try:
            done = subprocess.run(
                [
                    "ffmpeg", "-nostdin", "-v", "error", "-ss", seek, "-i", url, "-frames:v", "1",
                    "-f", "image2pipe", "-vcodec", "png", "pipe:1",
                ],
                capture_output=True,
                timeout=FRAME_TIMEOUT_SECONDS,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            # error-reporting: log-only — a slow or huge file has no preview this time.
            raise PreviewUnavailable("frame took too long") from exc
        if done.returncode == 0 and done.stdout:
            return to_jpeg(done.stdout)
    raise PreviewUnavailable("no frame could be read")


def _library_preview(source: PreviewSource) -> bytes:
    assert source.bucket and source.path
    blob = _bucket(source.bucket).blob(source.path)
    try:
        blob.reload()
    except Exception as exc:
        # error-reporting: log-only — a library file deleted since the post was read.
        if getattr(exc, "code", None) == 404:
            raise PreviewUnavailable("library file is gone") from exc
        raise
    content_type = (blob.content_type or "").lower()
    if content_type.startswith("image/"):
        if blob.size and blob.size > MAX_LIBRARY_IMAGE_BYTES:
            raise PreviewUnavailable("library image too large")
        return to_jpeg(blob.download_as_bytes())
    if content_type.startswith("video/"):
        return _video_frame(ensure_firebase_token(download_url(source.bucket, source.path)))
    raise PreviewUnavailable(f"no preview for {content_type or 'this file'}")


def render_preview(source: PreviewSource) -> bytes:
    """The JPEG for *source*. Raises `PreviewUnavailable` when there is none to make."""
    return _library_preview(source) if source.path else _remote_preview(source.url)


@router.get("/previews/{token}")
async def preview(token: str) -> Response:
    try:
        source = verify_preview_token(token)
    except PreviewRefused as refused:
        # error-reporting: log-only — a token this route does not serve.
        logger.info("[previews] refused: %s", refused.code)
        return JSONResponse({"error": refused.code, "message": refused.message}, status_code=refused.status)

    wait = preview_limiter.retry_after(source.workspace_id)
    if wait:
        return JSONResponse(
            {"error": "rate_limited", "message": "Too many previews for this workspace; try again shortly."},
            status_code=429,
            headers={"Retry-After": str(int(wait) + 1)},
        )

    try:
        jpeg = await asyncio.to_thread(render_preview, source)
    except PreviewUnavailable as gone:
        # error-reporting: log-only — the file is gone or not an image; nothing of ours to fix.
        logger.info("[previews] unavailable: %s", gone)
        return JSONResponse(
            {"error": "preview_unavailable", "message": "This post's image could not be read; the network may have removed it."},
            status_code=404,
        )
    except Exception:
        logger.exception("[previews] failed to make a preview")
        return JSONResponse({"error": "preview_failed", "message": "The preview could not be made."}, status_code=500)

    return Response(
        content=jpeg,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )
