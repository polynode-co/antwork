"""Firebase Storage operations for image upload."""

from __future__ import annotations

import base64
import binascii
import json
import logging
import math
import os
import re
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

import httpx
from cachetools import TTLCache
from firebase_admin import storage

from app.config import FIREBASE_STORAGE_BUCKET
from app.storage.safe_fetch import BlockedUrl, ResponseTooLarge, safe_get

# Upload ceilings, from the generated mirror of the web app's
# `platform-rules.json` (`uploadLimits`). One definition for the web's media
# page and routes, this module, and the post card's local upload; edit the
# canonical JSON and run `npm run platform-rules`.
_UPLOAD_LIMITS: dict[str, int] = json.loads(
    (Path(__file__).resolve().parents[1] / "mcp" / "platform_rules.json").read_text()
)["uploadLimits"]

logger = logging.getLogger(__name__)

# In-memory cache for inlined data: URLs. The MCP host re-calls
# list_social_accounts / list_media / get_post on every render, so without
# caching we re-download + re-encode every avatar and thumbnail repeatedly.
# Each entry is the full `data:image/...;base64,...` string keyed by
# (bucket, storage_path). Source bytes are immutable after upload (objects
# get a fresh storage path on overwrite via upload_image_to_storage), so we
# can hold previews for a full day to amortize cold-cache `list_media`
# slowness on the picker open.
_inline_cache: TTLCache = TTLCache(maxsize=1024, ttl=24 * 60 * 60)
_inline_cache_lock = threading.Lock()

# The image paths cache `None` for an object that cannot decode, so a plain
# `.get()` can't tell "cached failure" from "never seen". Read through this
# sentinel instead, or the negative entry never hits and the object
# re-downloads on every render.
_CACHE_MISS = object()


def _strip_data_uri(data: str) -> tuple[str, str | None]:
    """Strip data URI prefix (e.g. 'data:image/png;base64,...') and return (raw_b64, detected_mime)."""
    match = re.match(r"^data:([^;]+);base64,", data)
    if match:
        return data[match.end():], match.group(1)
    return data, None


class InvalidMediaPayload(ValueError):
    """The base64 a caller sent is not a complete, decodable file.

    Raised instead of letting `binascii.Error` ("Incorrect padding") escape:
    a truncated or malformed payload is the caller's input, not a defect of
    ours, and the tool that receives it has to tell the model what to do next
    rather than report a bare "Failed to upload media".
    """


def decode_media_base64(raw_b64: str, mime_type: str) -> bytes:
    """Decode a base64 file payload, tolerating the harmless variations.

    Hosts and models hand us base64 with line breaks, URL-safe characters, or
    the trailing `=` dropped — all of which carry the full file and decode
    fine once normalised. What cannot be repaired is a payload that was cut
    off: a length of 1 mod 4 is never valid base64, and an image whose bytes
    stop early fails Pillow's `verify()`. Those raise `InvalidMediaPayload`,
    because uploading them would store a broken file the platforms reject at
    publish time, hours later and far from the cause.
    """
    cleaned = re.sub(r"\s+", "", raw_b64).replace("-", "+").replace("_", "/").rstrip("=")
    if not cleaned or len(cleaned) % 4 == 1:
        raise InvalidMediaPayload("The base64 payload is truncated or malformed.")
    cleaned += "=" * (-len(cleaned) % 4)
    try:
        data = base64.b64decode(cleaned, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidMediaPayload("The base64 payload is not valid base64.") from exc

    if mime_type.startswith("image/") and mime_type != "image/svg+xml":
        from io import BytesIO

        from PIL import Image

        try:
            with Image.open(BytesIO(data)) as img:
                img.verify()
        except Exception as exc:
            raise InvalidMediaPayload(
                "The decoded bytes are not a complete image (the payload was likely cut off)."
            ) from exc
    return data


def _attach_download_token(blob) -> str | None:
    """Mint a Firebase Storage download token and persist it on blob metadata.

    The Firebase JS SDK does this automatically on every upload — the token
    becomes the `?token=…` query param that lets unauthenticated clients
    fetch the file. The Python Admin SDK does NOT do this, so URLs returned
    from agent-service uploads are unreadable from MCP-app sandbox iframes
    (which can't proxy auth — `connect-src 'none'`).

    Returns the minted token, or None if the metadata write failed (e.g. SA
    lacks storage.objects.update). Callers should handle the None case by
    returning a non-tokenized URL — `ensure_firebase_token` will fix it on
    read via a signed URL.
    """
    try:
        token = str(uuid.uuid4())
        blob.metadata = {"firebaseStorageDownloadTokens": token}
        blob.patch()
        return token
    except Exception:
        # error-reporting: log-only — the read-time fallback in
        # `ensure_firebase_token` mints the token on demand, so this recovers.
        #
        # `exc_info=True` was removed rather than kept: the bridge in
        # `analytics/errors.py` is installed at level=ERROR, so `logging`
        # discards a WARNING before `emit` ever runs. Carrying a traceback here
        # reported nothing and read as though it did.
        logger.warning("Failed to attach download token to blob; relying on read-time fallback")
        return None


_THUMBNAIL_MAX_DIM = 512   # Width/height cap for inlined thumbnails.
_THUMBNAIL_QUALITY = 75    # JPEG quality (good balance for web previews).
_RAW_DOWNLOAD_CAP = 12 * 1024 * 1024  # Refuse to download absurd files.
# Hard ceiling on an encoded preview, enforced rather than hoped for.
#
# The docstring below has always promised "~30-80 KB". Nothing measured it. A
# LinkedIn avatar with an alpha channel took the PNG branch and came out at
# 231 KB (2026-08-30, prd) — and every account-aware tool carries one of these
# per connected account, twice over, since the result ships as both a JSON
# text block and `structuredContent`. Two accounts was enough to push
# `list_social_accounts` past ChatGPT's tool-result cap, so the model received
# nothing at all and re-called the tool in a loop.
_THUMBNAIL_MAX_BYTES = 80 * 1024
# Quality ladder for the JPEG fallback. Each step is tried in order and the
# first result under budget wins.
_THUMBNAIL_FALLBACK_QUALITIES = (70, 55, 40)


def _encode_image_bytes(raw: bytes, source_label: str) -> str | None:
    """Pillow-downscale arbitrary image bytes and return a `data:` URL.

    Returns None on decode/encode failure. Caller logs the source.
    """
    try:
        from io import BytesIO

        from PIL import Image

        img = Image.open(BytesIO(raw))
        img.load()
        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)

        # Thumbnail BEFORE choosing a format, so both branches measure the
        # same pixels.
        if has_alpha and img.mode != "RGBA":
            img = img.convert("RGBA")
        elif not has_alpha and img.mode != "RGB":
            img = img.convert("RGB")
        img.thumbnail((_THUMBNAIL_MAX_DIM, _THUMBNAIL_MAX_DIM), Image.Resampling.LANCZOS)

        def _as_png(im: "Image.Image") -> bytes:
            buf = BytesIO()
            im.save(buf, format="PNG", optimize=True)
            return buf.getvalue()

        def _as_jpeg(im: "Image.Image", quality: int) -> bytes:
            buf = BytesIO()
            im.save(buf, format="JPEG", quality=quality, optimize=True)
            return buf.getvalue()

        # Transparency is worth keeping when it is cheap — most logos are flat
        # colour and compress to a few KB as PNG. A photograph with an alpha
        # channel is not cheap, and that is the case that broke the budget.
        thumb_bytes = None
        mime = ""
        if has_alpha:
            candidate = _as_png(img)
            if len(candidate) <= _THUMBNAIL_MAX_BYTES:
                thumb_bytes, mime = candidate, "image/png"
            else:
                # Flatten onto white and go to JPEG. This loses transparency,
                # which is a real cost — but only for images that could not
                # be delivered at all otherwise.
                flat = Image.new("RGB", img.size, (255, 255, 255))
                flat.paste(img, mask=img.split()[-1])
                img = flat
        if thumb_bytes is None:
            for quality in (_THUMBNAIL_QUALITY, *_THUMBNAIL_FALLBACK_QUALITIES):
                candidate = _as_jpeg(img, quality)
                if len(candidate) <= _THUMBNAIL_MAX_BYTES:
                    thumb_bytes, mime = candidate, "image/jpeg"
                    break
            else:
                # Nothing fit. Returning None is the correct answer, not a
                # failure: every caller falls back to the plain HTTPS URL,
                # which costs a few dozen bytes instead of a few hundred KB.
                logger.info(
                    "to_inline_data_url: %s exceeds %d B at every quality; "
                    "falling back to the plain URL",
                    source_label, _THUMBNAIL_MAX_BYTES,
                )
                return None
    except Exception as exc:
        # error-reporting: log-only — a preview that cannot decode recovers by
        # design (return None, caller renders a placeholder). No line of our
        # code changes in response, so this is the log tier, not an $exception.
        logger.warning("to_inline_data_url: thumbnail encode failed for %s: %s", source_label, exc)
        return None

    b64 = base64.b64encode(thumb_bytes).decode("ascii")
    logger.info(
        "to_inline_data_url: inlined %s (raw=%d → thumb=%d, %s)",
        source_label, len(raw), len(thumb_bytes), mime,
    )
    return f"data:{mime};base64,{b64}"


def _inline_external_url(url: str) -> str | None:
    """Fetch an arbitrary HTTPS image and return an inlined `data:` URL.

    Used for workspace logos, social-account profile pictures, and any
    other off-Firebase image that has to render inside an MCP-app sandbox
    iframe. SVG bytes are passed through unchanged (Pillow can't decode
    them); everything else goes through the same downscale path as the
    Firebase code.
    """
    cache_key = ("ext", url)
    with _inline_cache_lock:
        cached = _inline_cache.get(cache_key, _CACHE_MISS)
    if cached is not _CACHE_MISS:
        return cached

    try:
        with httpx.Client(timeout=8.0) as client:
            resp = safe_get(client, url, max_bytes=_RAW_DOWNLOAD_CAP)
            if resp.status_code != 200:
                logger.info("to_inline_data_url: external fetch %s -> %d", url, resp.status_code)
                return None
            raw = resp.content
            content_type = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
    except Exception as exc:
        # error-reporting: log-only — best-effort fetch of an arbitrary
        # third-party URL; caller falls back to the original URL.
        logger.warning("to_inline_data_url: external fetch failed for %s: %s", url, exc)
        return None

    if len(raw) > _RAW_DOWNLOAD_CAP:
        logger.info("to_inline_data_url: skipping %s (size %d > cap)", url, len(raw))
        return None

    if not content_type.startswith("image/"):
        # Some endpoints (e.g. dicebear) omit content-type headers — sniff
        # the first few bytes for known image magic numbers before giving up.
        if raw[:5] == b"<?xml" or raw[:4] == b"<svg" or b"<svg" in raw[:200]:
            content_type = "image/svg+xml"
        elif raw[:8] == b"\x89PNG\r\n\x1a\n":
            content_type = "image/png"
        elif raw[:3] == b"\xff\xd8\xff":
            content_type = "image/jpeg"
        elif raw[:6] in (b"GIF87a", b"GIF89a"):
            content_type = "image/gif"
        elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
            content_type = "image/webp"
        elif raw[4:8] == b"ftyp" and raw[8:12] in (b"avif", b"avis"):
            # ISO-BMFF box: bytes 4-8 are "ftyp", then the major brand.
            content_type = "image/avif"
        else:
            return None

    if content_type == "image/svg+xml":
        # Pillow can't render SVG without cairosvg; pass the raw markup
        # through. SVGs are typically tiny so this stays well under host
        # payload caps. We still cap at the raw-download size.
        b64 = base64.b64encode(raw).decode("ascii")
        data_url = f"data:image/svg+xml;base64,{b64}"
        with _inline_cache_lock:
            _inline_cache[cache_key] = data_url
        logger.info("to_inline_data_url: inlined %s (svg, raw=%d)", url, len(raw))
        return data_url

    data_url = _encode_image_bytes(raw, url)
    # Cache the None too: the source bytes are immutable, so an object that
    # cannot decode never will. Without this the object re-downloads and
    # re-logs on every render.
    with _inline_cache_lock:
        _inline_cache[cache_key] = data_url
    return data_url


def to_inline_data_url(url: str) -> str | None:
    """Fetch an image and return a downsized `data:` URL.

    MCP-app sandbox iframes are origin-isolated by the host: external HTTPS
    image loads are blocked even when the meta-tag CSP permits them, because
    the host injects a stricter cross-origin policy on top. `data:` URLs
    sidestep that — they don't go through the network at all.

    Two backing paths:
      - Firebase Storage URLs use the Admin SDK's authenticated download, so
        this works regardless of bucket public-read config (UBLA, ACLs,
        Firebase rules).
      - Any other HTTPS URL is fetched directly via httpx — used for
        workspace logos hosted off-Firebase (dicebear, Google
        userprofile, etc.).

    Pillow downscales raster images to <=512px on the longest edge and
    re-encodes as JPEG (or PNG when alpha is present AND the PNG fits the
    budget). Previews are capped at `_THUMBNAIL_MAX_BYTES`; anything that
    cannot be squeezed under it returns None so the caller falls back to the
    plain URL. SVGs are passed through unchanged.

    Returns None for empty input, non-image content, oversized originals
    (>12 MB), or any fetch/decode failure. Callers should fall back to the
    original URL when None is returned.
    """
    if not url:
        return None
    if url.startswith("data:"):
        return url

    if "firebasestorage.googleapis.com" not in url:
        if not url.startswith(("http://", "https://")):
            return None
        return _inline_external_url(url)

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return None
    storage_path = unquote(m.group(1))
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    cache_key = (bucket_name, storage_path)
    with _inline_cache_lock:
        cached = _inline_cache.get(cache_key, _CACHE_MISS)
    if cached is not _CACHE_MISS:
        return cached

    try:
        bucket = storage.bucket(bucket_name)
        blob = bucket.blob(storage_path)
        blob.reload()
    except Exception as exc:
        # error-reporting: log-only — preview recovers via placeholder on any
        # metadata read failure. Not cached: a transient reload can recover.
        logger.warning("to_inline_data_url: blob.reload() failed for %s: %s", url, exc)
        return None

    if blob.size and blob.size > _RAW_DOWNLOAD_CAP:
        logger.info("to_inline_data_url: skipping %s (size %d > cap)", storage_path, blob.size)
        return None

    content_type = (blob.content_type or "").lower()
    # Path-extension fallback: blobs uploaded via signed-PUT or older code
    # paths sometimes land with no Content-Type or "application/octet-stream"
    # even when the file is a perfectly valid JPEG/PNG. Reject only when the
    # content_type explicitly identifies a non-image (e.g. "video/*",
    # "application/pdf") — otherwise let Pillow attempt the decode and bail
    # on real failure in `_encode_image_bytes`.
    if not content_type.startswith("image/"):
        path_lower = storage_path.lower()
        # No .heic: Pillow cannot decode HEIC without pillow-heif (not a
        # declared dependency), so a HEIC blob would download only to fail
        # the decode path. Reject it up front and show the placeholder.
        looks_like_image = path_lower.endswith(
            (".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tiff", ".tif")
        )
        is_known_non_image = (
            content_type.startswith("video/")
            or content_type == "application/pdf"
            or content_type.startswith("audio/")
            or content_type.startswith("text/")
        )
        if is_known_non_image or not looks_like_image:
            return None

    try:
        raw = blob.download_as_bytes()
    except Exception as exc:
        # error-reporting: log-only — preview recovers via placeholder. Not
        # cached: a transient download failure can recover on the next render.
        logger.warning("to_inline_data_url: download failed for %s: %s", url, exc)
        return None

    data_url = _encode_image_bytes(raw, storage_path)
    # Cache the None too: the source bytes are immutable, so an object that
    # cannot decode never will. Without this the object re-downloads and
    # re-logs on every render.
    with _inline_cache_lock:
        _inline_cache[cache_key] = data_url
    return data_url


# Videos are stuck behind sandbox iframe CSPs that block `<video src=https:>`
# loads, so we can't decode frames client-side from a URL. The server pulls
# the bytes via the Admin SDK (auth is fine here), shells out to ffmpeg to
# extract one early frame, and re-encodes via Pillow to keep the wire size
# small. Results are cached the same way image thumbnails are, and the
# caller (get_workspace_media) persists the result back to the media doc so
# repeated picker opens skip ffmpeg entirely.
_VIDEO_DOWNLOAD_CAP = 60 * 1024 * 1024  # Don't pull >60 MB videos for a frame.
_VIDEO_FRAME_TIMESTAMP = "00:00:01"  # Seek slightly past the start; first frame is often black.
_VIDEO_FFMPEG_TIMEOUT = 8.0  # Seconds. First-frame extraction is fast for normal files.


def extract_video_thumbnail_data_url(url: str) -> str | None:
    """Pull a Firebase Storage video, grab one frame, return a `data:` URL.

    Returns None if ffmpeg isn't installed, the blob can't be downloaded,
    the video is over the size cap, the codec is unsupported, or frame
    extraction fails. Callers should fall back to a labeled placeholder.
    """
    if not url or "firebasestorage.googleapis.com" not in url:
        return None

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return None
    storage_path = unquote(m.group(1))
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    cache_key = ("video-frame", bucket_name, storage_path)
    with _inline_cache_lock:
        cached = _inline_cache.get(cache_key)
    if cached is not None:
        return cached

    try:
        bucket = storage.bucket(bucket_name)
        blob = bucket.blob(storage_path)
        blob.reload()
    except Exception as exc:
        # error-reporting: log-only — picker shows a VIDEO placeholder. Not
        # cached: a transient reload can recover.
        logger.warning("extract_video_thumbnail: blob.reload() failed for %s: %s", url, exc)
        return None

    if blob.size and blob.size > _VIDEO_DOWNLOAD_CAP:
        logger.warning(
            "extract_video_thumbnail: skipping %s (size %d > %d cap) — picker will show VIDEO placeholder",
            storage_path, blob.size, _VIDEO_DOWNLOAD_CAP,
        )
        return None

    try:
        raw = blob.download_as_bytes()
    except Exception as exc:
        # error-reporting: log-only — picker shows a VIDEO placeholder. Not
        # cached: a transient download failure can recover.
        logger.warning("extract_video_thumbnail: download failed for %s: %s", url, exc)
        return None

    import shutil
    import subprocess
    import tempfile

    if not shutil.which("ffmpeg"):
        # ffmpeg missing from the image (e.g. local dev without it).
        # Picker falls back to the "VIDEO" tile placeholder.
        logger.warning(
            "extract_video_thumbnail: ffmpeg not on PATH; %s will show VIDEO placeholder",
            storage_path,
        )
        return None

    # Write to a temp file so ffmpeg can seek. Piping via stdin breaks for
    # MP4s whose moov atom is at the end of the file (the common iPhone/web
    # export shape) — ffmpeg can't parse metadata without seeking back to
    # the start and fails with "Could not open encoder before EOF". Temp
    # file path lets ffmpeg seek freely. Output is PNG (any pix_fmt works,
    # no yuvj coupling like mjpeg); Pillow re-encodes for wire size in
    # _encode_image_bytes regardless of the intermediate format.
    tmp_path: str | None = None
    data_url: str | None = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            tmp.write(raw)
            tmp_path = tmp.name

        def _run(seek_to: str | None) -> subprocess.CompletedProcess[bytes]:
            cmd = ["ffmpeg", "-loglevel", "error"]
            # -ss before -i: input-side fast seek to ~1s (avoids decoding
            # leading frames). Skipped on the retry path so short clips
            # without a frame at t=1s still get the absolute first frame.
            if seek_to:
                cmd += ["-ss", seek_to]
            cmd += [
                "-i", tmp_path,  # type: ignore[list-item]
                "-frames:v", "1",
                "-an",
                "-f", "image2",
                "-vcodec", "png",
                "pipe:1",
            ]
            return subprocess.run(
                cmd, capture_output=True, timeout=_VIDEO_FFMPEG_TIMEOUT, check=False,
            )

        try:
            result = _run(_VIDEO_FRAME_TIMESTAMP)
        except subprocess.TimeoutExpired:
            # error-reporting: log-only — picker shows a VIDEO placeholder, and
            # a slow decode is a property of the file, not of this code.
            logger.warning("extract_video_thumbnail: ffmpeg timed out for %s", storage_path)
            return None
        except Exception as exc:
            # error-reporting: log-only — picker shows a VIDEO placeholder.
            logger.warning("extract_video_thumbnail: ffmpeg invocation failed for %s: %s", storage_path, exc)
            return None

        if result.returncode != 0 or not result.stdout:
            # Short clips: no frame at t=1s. Retry from t=0; first frame may
            # be black/empty but it beats no preview at all.
            try:
                result = _run(None)
            except Exception as exc:
                # error-reporting: log-only — picker shows a VIDEO placeholder.
                logger.warning("extract_video_thumbnail: ffmpeg retry failed for %s: %s", storage_path, exc)
                return None
            if result.returncode != 0 or not result.stdout:
                stderr_tail = (result.stderr or b"").decode("utf-8", errors="replace").strip()[-400:]
                logger.warning(
                    "extract_video_thumbnail: ffmpeg returned no frame for %s (rc=%d) — stderr: %s",
                    storage_path, result.returncode, stderr_tail,
                )
                return None

        data_url = _encode_image_bytes(result.stdout, storage_path)
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                # error-reporting: log-only — best-effort tempfile cleanup in a
                # `finally`; Cloud Run reclaims the container anyway.
                pass
    if data_url is not None:
        with _inline_cache_lock:
            _inline_cache[cache_key] = data_url
    return data_url


# PDFs need first-page rendering for the media-library tile so the user sees
# the document instead of a "PDF" placeholder. Same shape as the video helper:
# pull bytes via Admin SDK, render via pypdfium2 (pure-pip, ships its own
# binary), re-encode through Pillow for size, cache like everything else.
_PDF_DOWNLOAD_CAP = 30 * 1024 * 1024  # Don't pull >30 MB PDFs for one page.
_PDF_RENDER_SCALE = 1.5  # ~150 DPI — enough for a sharp 512px tile preview.


def probe_video_duration_seconds(url: str) -> float | None:
    """Video length in seconds, read with ffprobe. None when it can't be read.

    Recorded on the media doc at upload so the publish guards can enforce the
    platform's duration cap without downloading anything. Until this existed,
    length was measured only inside the web app's publishers — after the post
    was written, scheduled, dispatched and the bytes pulled down — so an
    over-long clip came back as a failed post minutes later, addressed to
    nobody. One prd user hit that on a 4:23 video against YouTube Shorts' 3:00.

    Returns None for every uncertainty: no ffprobe, a blob we cannot read, a
    container it does not understand, a non-finite result. Callers must treat
    None as "do not block" — refusing a valid video because we could not
    measure it is worse than the late rejection this replaces.
    """
    if not url or "firebasestorage.googleapis.com" not in url:
        return None

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return None
    storage_path = unquote(m.group(1))
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    import shutil
    import subprocess
    import tempfile

    if not shutil.which("ffprobe"):
        # ffprobe ships with ffmpeg, which the Dockerfile installs. Missing it
        # means local dev without ffmpeg; the length simply stays unknown.
        logger.info("probe_video_duration: ffprobe not on PATH; length unknown for %s", storage_path)
        return None

    try:
        bucket = storage.bucket(bucket_name)
        blob = bucket.blob(storage_path)
        blob.reload()
        if blob.size and blob.size > _VIDEO_DOWNLOAD_CAP:
            logger.info(
                "probe_video_duration: skipping %s (size %d > %d cap)",
                storage_path, blob.size, _VIDEO_DOWNLOAD_CAP,
            )
            return None
        raw = blob.download_as_bytes()
    except Exception as exc:
        # error-reporting: log-only — an unmeasured video is a supported state,
        # not a defect. The publisher still checks length from the bytes.
        logger.warning("probe_video_duration: could not read %s: %s", storage_path, exc)
        return None

    tmp_path: str | None = None
    try:
        # A temp file rather than stdin, for the same reason the thumbnail
        # extractor uses one: an MP4 with its moov atom at the end (the common
        # phone-export shape) cannot be parsed without seeking back.
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            tmp.write(raw)
            tmp_path = tmp.name

        result = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                tmp_path,
            ],
            capture_output=True,
            timeout=30,
        )
        if result.returncode != 0:
            logger.info(
                "probe_video_duration: ffprobe rc=%d for %s — length unknown",
                result.returncode, storage_path,
            )
            return None

        seconds = float(result.stdout.decode("utf-8", "replace").strip())
        # "N/A" parses as a ValueError; inf and 0 are ffprobe's way of saying it
        # does not know either.
        if not math.isfinite(seconds) or seconds <= 0:
            return None
        return seconds
    except (ValueError, subprocess.TimeoutExpired, OSError) as exc:
        # error-reporting: log-only — same contract as above.
        logger.warning("probe_video_duration: ffprobe failed for %s: %s", storage_path, exc)
        return None
    finally:
        if tmp_path:
            try:
                os.unlink(tmp_path)
            except OSError:
                # error-reporting: log-only — best-effort cleanup of our own
                # temp file. Cloud Run's filesystem is per-instance and
                # ephemeral, so a leaked temp file dies with the container.
                pass


def extract_pdf_thumbnail_data_url(url: str) -> str | None:
    """Pull a Firebase Storage PDF, render page 1, return a `data:` URL.

    Returns None if pypdfium2 isn't available, the blob can't be downloaded,
    the file is over the size cap, or the PDF is encrypted/corrupt. Callers
    should fall back to a labeled placeholder.
    """
    if not url or "firebasestorage.googleapis.com" not in url:
        return None

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return None
    storage_path = unquote(m.group(1))
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    cache_key = ("pdf-page1", bucket_name, storage_path)
    with _inline_cache_lock:
        cached = _inline_cache.get(cache_key)
    if cached is not None:
        return cached

    try:
        bucket = storage.bucket(bucket_name)
        blob = bucket.blob(storage_path)
        blob.reload()
    except Exception as exc:
        # error-reporting: log-only — tile shows a PDF placeholder. Not
        # cached: a transient reload can recover.
        logger.warning("extract_pdf_thumbnail: blob.reload() failed for %s: %s", url, exc)
        return None

    if blob.size and blob.size > _PDF_DOWNLOAD_CAP:
        logger.info(
            "extract_pdf_thumbnail: skipping %s (size %d > cap)", storage_path, blob.size
        )
        return None

    try:
        raw = blob.download_as_bytes()
    except Exception as exc:
        # error-reporting: log-only — tile shows a PDF placeholder. Not
        # cached: a transient download failure can recover.
        logger.warning("extract_pdf_thumbnail: download failed for %s: %s", url, exc)
        return None

    try:
        import pypdfium2  # type: ignore
    except ImportError:
        # error-reporting: log-only — optional dependency; PDFs fall back to a
        # generic placeholder where it is absent.
        logger.debug("extract_pdf_thumbnail: pypdfium2 not installed; skipping %s", storage_path)
        return None

    try:
        doc = pypdfium2.PdfDocument(raw)
        if len(doc) == 0:
            return None
        page = doc[0]
        pil_image = page.render(scale=_PDF_RENDER_SCALE).to_pil()
        page.close()
        doc.close()
    except Exception as exc:
        # error-reporting: log-only — tile shows a PDF placeholder. An
        # encrypted or corrupt PDF recovers by design.
        logger.warning("extract_pdf_thumbnail: render failed for %s: %s", storage_path, exc)
        return None

    from io import BytesIO
    buf = BytesIO()
    pil_image.save(buf, format="PNG", optimize=True)
    raw_png = buf.getvalue()

    # Reuse the standard image downscale path so the PDF preview comes out
    # the same size class as image thumbs (~30–80 KB) instead of multi-MB.
    data_url = _encode_image_bytes(raw_png, storage_path)
    if data_url is not None:
        with _inline_cache_lock:
            _inline_cache[cache_key] = data_url
    return data_url


def ensure_firebase_token(url: str) -> str:
    """Return a fetch-ready URL for a Firebase Storage object.

    Used at MCP-server response time so media URLs work inside MCP-app
    sandbox iframes (which can't proxy auth — `connect-src 'none'`).

    Strategy: prefer v4 signed URLs because they work regardless of bucket
    config (Uniform Bucket-Level Access, no public ACL, no Firebase rule
    coverage). Fall back to the `firebaseStorageDownloadTokens` metadata
    path only if signing isn't available (no SA signing creds in this env).

    Idempotent: URLs that already carry `?token=…` and non-Firebase URLs
    are returned unchanged. `storage.googleapis.com` URLs are also left
    alone — they're either already-signed or expected-public.
    """
    if not url or "firebasestorage.googleapis.com" not in url:
        return url
    if "token=" in url:
        return url

    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return url
    storage_path = unquote(m.group(1))

    # Extract bucket from the URL itself — some legacy uploads may live in a
    # different bucket than FIREBASE_STORAGE_BUCKET.
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    try:
        bucket = storage.bucket(bucket_name)
        blob = bucket.blob(storage_path)
    except Exception:
        logger.exception("ensure_firebase_token: bucket/blob lookup failed for %s", url)
        return url

    # Path 1: v4 signed URL. Works regardless of bucket rules / UBLA / ACLs.
    # Requires the SA to be able to sign blobs — typically Cloud Run + ADC +
    # `roles/iam.serviceAccountTokenCreator` on the SA, or a JSON key file.
    # Local gcloud user creds CANNOT sign (no private key); that path silently
    # falls through to the metadata token below (debug log, no traceback —
    # this is expected, not an error).
    try:
        from datetime import timedelta
        return blob.generate_signed_url(
            version="v4",
            expiration=timedelta(hours=24),
            method="GET",
        )
    except AttributeError:
        # error-reporting: log-only — raised by google-cloud-storage when creds
        # lack a private key (user creds via `gcloud auth application-default
        # login`). Expected on local dev; path 2 below is the fallback.
        logger.debug("ensure_firebase_token: SA can't sign; trying metadata token for %s", storage_path)
    except Exception:
        # error-reporting: log-only — path 2 below is the fallback for exactly
        # this, and it is the normal outcome wherever the SA cannot sign.
        # `exc_info` dropped: WARNING never reaches the PostHog bridge.
        logger.warning("ensure_firebase_token: signing failed for %s; trying metadata token", url)

    # Path 2: read or mint a `firebaseStorageDownloadTokens` metadata entry.
    # Requires storage.objects.{get,update} on the SA.
    try:
        blob.reload()
        existing = (blob.metadata or {}).get("firebaseStorageDownloadTokens")
        if existing:
            token = existing.split(",")[0]
        else:
            token = str(uuid.uuid4())
            blob.metadata = {**(blob.metadata or {}), "firebaseStorageDownloadTokens": token}
            blob.patch()
        sep = "&" if "?" in url else "?"
        return f"{url}{sep}token={token}"
    except Exception:
        # error-reporting: log-only — the original URL still resolves for any
        # object a caller can already read; this only skips the token suffix.
        # `exc_info` dropped: WARNING never reaches the PostHog bridge.
        logger.warning("ensure_firebase_token: token fallback failed for %s — returning original URL", url)
        return url


def upload_bytes_to_storage(
    workspace_id: str,
    data: bytes,
    *,
    file_name: str,
    content_type: str,
    prefix: str = "upload",
) -> str:
    """Upload raw bytes to Firebase Storage and return the public download URL.

    Used by the multipart upload endpoint that backs the in-chat drop-zone
    iframe — the iframe streams a file straight here without the base64
    detour `upload_image_to_storage` requires.
    """
    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", file_name)[:120] or "upload"
    storage_path = f"workspaces/{workspace_id}/media/{prefix}-{int(time.time() * 1000)}-{safe_name}"

    bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
    blob = bucket.blob(storage_path)
    logger.info("Uploading %d bytes to %s", len(data), storage_path)
    blob.upload_from_string(data, content_type=content_type or "application/octet-stream")
    token = _attach_download_token(blob)

    encoded_path = quote(storage_path, safe="")
    base_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
    return f"{base_url}&token={token}" if token else base_url


def upload_image_to_storage(
    workspace_id: str,
    image_base64: str,
    mime_type: str = "image/png",
) -> str:
    """Upload a base64-encoded image to Firebase Storage and return a public URL."""
    # Strip data URI prefix if present (e.g. from MCP clients sending inline images)
    raw_b64, detected_mime = _strip_data_uri(image_base64)
    if detected_mime:
        mime_type = detected_mime

    ext = mime_type.split("/")[1] if "/" in mime_type else "png"
    file_name = f"upload-{int(time.time() * 1000)}.{ext}"
    storage_path = f"workspaces/{workspace_id}/media/{file_name}"

    bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
    blob = bucket.blob(storage_path)

    image_bytes = decode_media_base64(raw_b64, mime_type)
    logger.info("Uploading %d bytes to %s", len(image_bytes), storage_path)
    blob.upload_from_string(image_bytes, content_type=mime_type)
    token = _attach_download_token(blob)

    encoded_path = quote(storage_path, safe="")
    base_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
    return f"{base_url}&token={token}" if token else base_url


# A link is fetched whole into memory (`safe_get` buffers the body) before it
# is stored, on a service with 1 GiB of RAM, so this path stays well under the
# store's own 1 GB video cap. Bigger files go through the signed-URL upload
# (`request_upload_url`) or the web app's Media page, which never touch our
# memory; the `too_large` refusal says so.
_UPLOAD_MAX_BYTES = _UPLOAD_LIMITS["urlFetchBytes"]


def sniff_media_type(data: bytes) -> str | None:
    """MIME type of a supported image, video or PDF, read from its magic bytes.

    Returns None for anything else, SVG included: an SVG can carry script, and
    nothing we publish to accepts one.
    """
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:5] == b"%PDF-":
        return "application/pdf"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm"
    if data[4:8] == b"ftyp":
        brand = data[8:12]
        if brand in (b"avif", b"avis"):
            return "image/avif"
        if brand in (b"heic", b"heix", b"hevc", b"heim", b"heis", b"mif1", b"msf1"):
            return None  # HEIC/HEIF: not something any platform takes
        if brand == b"qt  ":
            return "video/quicktime"
        return "video/mp4"
    return None


_IMAGE_MAX_BYTES = _UPLOAD_LIMITS["imageBytes"]


@dataclass(frozen=True)
class UrlUploadFailure:
    """Why a URL could not become a stored media file.

    `code` is stable and machine-readable; `status` is the remote's HTTP
    status when that is the reason. Every one of these is the caller's link
    (or the remote host), never a line of ours, so they are log lines only.
    """

    code: str
    status: int | None = None
    size: int | None = None
    max_size: int | None = None


def _url_host_only(url: str) -> str:
    """The hostname of `url`, for logs. The path and query can be a signed
    URL's credential, so they are never logged."""
    try:
        return (urlparse(url).hostname or "").lower() or "<no host>"
    except ValueError:
        # error-reporting: log-only — an unparseable URL has no host to log.
        return "<unparseable>"


def _looks_like_html(data: bytes) -> bool:
    head = data[:512].lstrip().lower()
    return head.startswith((b"<!doctype html", b"<html", b"<head", b"<body")) or b"<html" in head


def fetch_and_upload_from_url(
    workspace_id: str,
    source_url: str,
    *,
    prefix: str = "logo",
) -> str | UrlUploadFailure:
    """Download a media file from *source_url* and upload it to Firebase Storage.

    Supports images, PDFs, and videos. Returns the public download URL, or a
    `UrlUploadFailure` naming why not, so a caller can tell the user (or the
    model) what to do about it instead of a generic "failed".
    """
    host = _url_host_only(source_url)
    try:
        with httpx.Client(timeout=60) as client:
            resp = safe_get(client, source_url, max_bytes=_UPLOAD_MAX_BYTES)
        if resp.status_code != 200:
            # error-reporting: log-only — a user-supplied URL that answers
            # non-200 is their link, not a line of our code.
            logger.warning("upload_from_url: %s -> %d", host, resp.status_code)
            return UrlUploadFailure("remote_http_error", status=resp.status_code)
        data = resp.content

        # The bytes decide what this is, not the server's Content-Type.
        content_type = sniff_media_type(data)
        if content_type is None:
            code = "not_a_file" if _looks_like_html(data) else "unsupported_type"
            logger.warning("upload_from_url: %s is not a supported image, video or PDF (%s)", host, code)
            return UrlUploadFailure(code)

        # Size limits: the URL-fetch cap for PDFs/videos, the image cap for images.
        is_pdf = content_type == "application/pdf"
        is_video = content_type.startswith("video/")
        max_size = _UPLOAD_MAX_BYTES if (is_pdf or is_video) else _IMAGE_MAX_BYTES
        if len(data) < 100:
            logger.warning("upload_from_url: %s returned %d bytes", host, len(data))
            return UrlUploadFailure("empty_file", size=len(data))
        if len(data) > max_size:
            logger.warning("upload_from_url: %s is %d bytes (max %d)", host, len(data), max_size)
            return UrlUploadFailure("too_large", size=len(data), max_size=max_size)

        # From the sniffed type, never the URL: a `.svg` or `.html` path on a
        # PNG would otherwise name the stored object after the caller's claim.
        ext = _MIME_TO_EXT.get(content_type, "bin")

        file_name = f"{prefix}-{int(time.time() * 1000)}.{ext}"
        storage_path = f"workspaces/{workspace_id}/media/{file_name}"

        bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
        blob = bucket.blob(storage_path)
        blob.upload_from_string(data, content_type=content_type)
        token = _attach_download_token(blob)

        encoded_path = quote(storage_path, safe="")
        base_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
        download_url = f"{base_url}&token={token}" if token else base_url

        logger.info("Uploaded media from %s to Storage: %s", host, storage_path)
        return download_url
    except ResponseTooLarge:
        # error-reporting: log-only — the caller's file is over the cap.
        logger.warning("upload_from_url: %s exceeds %d bytes", host, _UPLOAD_MAX_BYTES)
        return UrlUploadFailure("too_large", max_size=_UPLOAD_MAX_BYTES)
    except BlockedUrl as exc:
        # error-reporting: log-only — a refused URL is the caller's input
        # (often a deliberate probe), and each one filing an `$exception`
        # would hand the repair loop a PR to write per attempt.
        logger.warning("upload_from_url: refused %s: %s", host, exc)
        return UrlUploadFailure("blocked_url")
    except httpx.TimeoutException as exc:
        # error-reporting: log-only — a slow third-party host.
        logger.warning("upload_from_url: fetch timed out for %s: %s", host, type(exc).__name__)
        return UrlUploadFailure("fetch_timeout")
    except httpx.HTTPError as exc:
        # error-reporting: log-only — fetch of an arbitrary third-party URL.
        logger.warning("upload_from_url: fetch failed for %s: %s", host, type(exc).__name__)
        return UrlUploadFailure("fetch_failed")
    except Exception:
        logger.exception("Failed to upload file from %s", host)
        return UrlUploadFailure("storage_failed")


def upload_from_url(
    workspace_id: str,
    source_url: str,
    *,
    prefix: str = "logo",
) -> str | None:
    """`fetch_and_upload_from_url` for callers that only need the URL or None."""
    result = fetch_and_upload_from_url(workspace_id, source_url, prefix=prefix)
    return result if isinstance(result, str) else None


# ---------------------------------------------------------------------------
# Signed-PUT direct upload (LLM-on-CLI path)
#
# Lets a host LLM with a local file PUT bytes straight to the workspace media
# bucket via curl, bypassing both `image_url` (needs a public source URL) and
# `image_base64` (bytes would ride the LLM transcript). The flow is:
#
#   1. mint_signed_upload_url(wid, mime, size)  → (signed_url, gcs_path, ttl)
#   2. client: curl -X PUT --upload-file <path> -H 'Content-Type: <mime>' <signed_url>
#   3. finalize_signed_upload(wid, gcs_path, mime, size)  → (download_url, size)
#
# Mirrors the supported-types list in upload_media's docstring and the size
# caps in upload_from_url at firebase_storage.py:614.
# ---------------------------------------------------------------------------

_ALLOWED_UPLOAD_MIMES_IMAGE = frozenset(
    {"image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"}
)
_ALLOWED_UPLOAD_MIMES_VIDEO = frozenset({"video/mp4", "video/quicktime", "video/webm"})
_ALLOWED_UPLOAD_MIMES_DOC = frozenset({"application/pdf"})

_MAX_BYTES_IMAGE = _UPLOAD_LIMITS["imageBytes"]
# The same number as MAX_VIDEO_PDF_UPLOAD_BYTES in
# src/lib/media/upload-limits.ts, which carries the reasoning. Both read
# `uploadLimits` from the platform rules.
_MAX_BYTES_VIDEO_PDF = _UPLOAD_LIMITS["videoPdfBytes"]

_MIME_TO_EXT = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/avif": "avif",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
    "video/webm": "webm",
    "application/pdf": "pdf",
}


def upload_size_cap_for_mime(mime_type: str) -> int | None:
    """Return the byte cap for *mime_type*, or None if the type isn't allowed.

    Exposed (no underscore) so the MCP tools can call it directly to return
    structured size-limit errors without re-deriving the cap.
    """
    if mime_type in _ALLOWED_UPLOAD_MIMES_IMAGE:
        return _MAX_BYTES_IMAGE
    if mime_type in _ALLOWED_UPLOAD_MIMES_VIDEO or mime_type in _ALLOWED_UPLOAD_MIMES_DOC:
        return _MAX_BYTES_VIDEO_PDF
    return None


def mint_signed_upload_url(
    workspace_id: str,
    mime_type: str,
    byte_size: int,
    *,
    ttl_seconds: int = 600,
) -> tuple[str, str, int] | None:
    """Mint a v4 signed PUT URL for a direct-to-GCS upload.

    Returns (signed_url, gcs_path, ttl_seconds) on success. The signed URL
    pins Content-Type so the client must send a matching header at PUT
    time. The gcs_path lives under the caller's workspace media prefix
    with a 16-byte random suffix, so a leaked URL is a single-shot
    capability scoped to one nonexistent object.

    Returns None when:
      - mime_type isn't on the allow-list,
      - byte_size is non-positive or above the per-type cap,
      - the SA can't sign (no private key — same case ensure_firebase_token
        falls through for GET). Local `gcloud auth application-default
        login` creds hit this; Cloud Run + roles/iam.serviceAccountTokenCreator
        works.

    Size is NOT pinned in the signed URL — `finalize_signed_upload` checks
    the actual blob size against the caller's declared size at register
    time. Keeps the curl invocation a plain PUT with one header.
    """
    cap = upload_size_cap_for_mime(mime_type)
    if cap is None:
        logger.warning("mint_signed_upload_url: disallowed mime %r", mime_type)
        return None
    if byte_size <= 0 or byte_size > cap:
        logger.warning(
            "mint_signed_upload_url: byte_size %d out of range for %s (cap %d)",
            byte_size, mime_type, cap,
        )
        return None

    ext = _MIME_TO_EXT.get(mime_type, "bin")
    rand_suffix = uuid.uuid4().hex[:16]
    gcs_path = f"workspaces/{workspace_id}/media/upload-{int(time.time() * 1000)}-{rand_suffix}.{ext}"

    try:
        from datetime import timedelta

        import google.auth
        import google.auth.transport.requests

        bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
        blob = bucket.blob(gcs_path)

        # Cloud Run metadata-server creds have no local private key, so
        # blob.generate_signed_url() throws AttributeError if we don't tell
        # it to sign via the IAM signBlob API. Pass service_account_email +
        # a fresh access token to route signing through IAM (requires
        # roles/iam.serviceAccountTokenCreator on the SA itself).
        creds, _ = google.auth.default()
        creds.refresh(google.auth.transport.requests.Request())
        sa_email = getattr(creds, "service_account_email", None)

        signed_url = blob.generate_signed_url(
            version="v4",
            method="PUT",
            expiration=timedelta(seconds=ttl_seconds),
            content_type=mime_type,
            service_account_email=sa_email,
            access_token=creds.token,
        )
    except Exception:
        logger.exception("mint_signed_upload_url: signing failed for %s", gcs_path)
        return None

    return signed_url, gcs_path, ttl_seconds


def finalize_signed_upload(
    workspace_id: str,
    gcs_path: str,
    expected_mime_type: str,
    expected_byte_size: int,
) -> tuple[str, int] | None:
    """Validate a freshly-PUT object, attach a download token, return its URL.

    Returns (download_url, byte_size) on success. download_url has the same
    shape upload_image_to_storage / upload_from_url / upload_bytes_to_storage
    return, so it can be passed straight to attach_media.

    Returns None when:
      - gcs_path isn't under workspaces/{workspace_id}/media/,
      - the object doesn't exist at gcs_path (LLM forgot to PUT or PUT 4xx'd),
      - the object's stored Content-Type doesn't match expected_mime_type,
      - the object's size doesn't match expected_byte_size.
    """
    expected_prefix = f"workspaces/{workspace_id}/media/"
    if not gcs_path.startswith(expected_prefix):
        logger.warning(
            "finalize_signed_upload: rejected gcs_path %r (not under %r)",
            gcs_path, expected_prefix,
        )
        return None

    try:
        bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
        blob = bucket.blob(gcs_path)
        blob.reload()
    except Exception:
        # Reported, unlike the three fallbacks above: there is no path after
        # this one. The caller turns a None into "Failed to finalize upload" for
        # the model, so the user's upload is simply lost — and the causes are
        # all ours (wrong bucket, missing storage.objects.get, a path the signed
        # URL never wrote to). `logger.exception`, not `warning(exc_info=True)`,
        # because the bridge only sees ERROR and above.
        logger.exception(
            "finalize_signed_upload: blob not found or unreadable at %s",
            gcs_path,
        )
        return None

    actual_mime = (blob.content_type or "").lower().split(";")[0].strip()
    if actual_mime != expected_mime_type.lower():
        logger.warning(
            "finalize_signed_upload: mime mismatch at %s — declared %s, stored %s",
            gcs_path, expected_mime_type, actual_mime,
        )
        return None

    byte_size = blob.size or 0
    if byte_size != expected_byte_size:
        logger.warning(
            "finalize_signed_upload: size mismatch at %s — declared %d, stored %d",
            gcs_path, expected_byte_size, byte_size,
        )
        return None

    token = _attach_download_token(blob)
    encoded_path = quote(gcs_path, safe="")
    base_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
    download_url = f"{base_url}&token={token}" if token else base_url
    return download_url, byte_size
