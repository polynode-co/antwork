"""Firebase Storage operations for image upload."""

from __future__ import annotations

import base64
import logging
import re
import threading
import time
import uuid
from urllib.parse import quote, unquote, urlparse

import httpx
from cachetools import TTLCache
from firebase_admin import storage

from app.config import FIREBASE_STORAGE_BUCKET

logger = logging.getLogger(__name__)

# In-memory cache for inlined data: URLs. The MCP host re-calls
# list_social_accounts / list_media / get_post on every render, so without
# caching we re-download + re-encode every avatar and thumbnail repeatedly.
# Each entry is the full `data:image/...;base64,...` string keyed by
# (bucket, storage_path). 10-minute TTL is short enough to pick up new
# uploads, long enough to amortize a session's repeated tool calls.
_inline_cache: TTLCache = TTLCache(maxsize=512, ttl=600)
_inline_cache_lock = threading.Lock()


def _strip_data_uri(data: str) -> tuple[str, str | None]:
    """Strip data URI prefix (e.g. 'data:image/png;base64,...') and return (raw_b64, detected_mime)."""
    match = re.match(r"^data:([^;]+);base64,", data)
    if match:
        return data[match.end():], match.group(1)
    return data, None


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
        logger.warning("Failed to attach download token to blob; relying on read-time fallback", exc_info=True)
        return None


_THUMBNAIL_MAX_DIM = 512   # Width/height cap for inlined thumbnails.
_THUMBNAIL_QUALITY = 75    # JPEG quality (good balance for web previews).
_RAW_DOWNLOAD_CAP = 12 * 1024 * 1024  # Refuse to download absurd files.


def to_inline_data_url(url: str) -> str | None:
    """Fetch a Firebase Storage image and return a downsized `data:` URL.

    MCP-app sandbox iframes are origin-isolated by the host: external HTTPS
    image loads are blocked even when the meta-tag CSP permits them, because
    the host injects a stricter cross-origin policy on top. `data:` URLs
    sidestep that — they don't go through the network at all. We use the
    Admin SDK's authenticated download so this works regardless of the
    bucket's public-read configuration (UBLA, ACLs, Firebase rules).

    Pillow downscales the image to <=512px on the longest edge and re-encodes
    as JPEG (or PNG when alpha is present), keeping each preview ~30–80 KB.
    That's ~50× smaller than the original and well under MCP host payload
    caps, so the tool response stays small enough to be passed through
    intact (large data URLs were getting truncated/dropped by the host,
    leaving the gallery with no items).

    Returns None for non-Firebase URLs, non-image content, oversized originals
    (>12 MB), or any fetch/decode failure. Callers should fall back to the
    original URL when None is returned.
    """
    if not url or "firebasestorage.googleapis.com" not in url:
        return None
    m = re.search(r"/o/([^?]+)", url)
    if not m:
        return None
    storage_path = unquote(m.group(1))
    bucket_match = re.search(r"/b/([^/]+)/o/", url)
    bucket_name = bucket_match.group(1) if bucket_match else FIREBASE_STORAGE_BUCKET

    cache_key = (bucket_name, storage_path)
    with _inline_cache_lock:
        cached = _inline_cache.get(cache_key)
    if cached is not None:
        return cached

    try:
        bucket = storage.bucket(bucket_name)
        blob = bucket.blob(storage_path)
        blob.reload()
    except Exception:
        logger.exception("to_inline_data_url: blob.reload() failed for %s", url)
        return None

    if blob.size and blob.size > _RAW_DOWNLOAD_CAP:
        logger.info("to_inline_data_url: skipping %s (size %d > cap)", storage_path, blob.size)
        return None

    content_type = (blob.content_type or "").lower()
    if not content_type.startswith("image/"):
        return None

    try:
        raw = blob.download_as_bytes()
    except Exception:
        logger.exception("to_inline_data_url: download failed for %s", url)
        return None

    try:
        from io import BytesIO
        from PIL import Image

        img = Image.open(BytesIO(raw))
        img.load()
        # Preserve transparency: PNG/WebP with alpha stay PNG; everything else
        # becomes JPEG (much smaller). Convert palette/RGBA→appropriate mode.
        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
        out_format = "PNG" if has_alpha else "JPEG"
        if out_format == "JPEG" and img.mode != "RGB":
            img = img.convert("RGB")

        img.thumbnail((_THUMBNAIL_MAX_DIM, _THUMBNAIL_MAX_DIM), Image.Resampling.LANCZOS)

        buf = BytesIO()
        if out_format == "JPEG":
            img.save(buf, format="JPEG", quality=_THUMBNAIL_QUALITY, optimize=True)
            mime = "image/jpeg"
        else:
            img.save(buf, format="PNG", optimize=True)
            mime = "image/png"
        thumb_bytes = buf.getvalue()
    except Exception:
        logger.exception("to_inline_data_url: thumbnail encode failed for %s", url)
        return None

    b64 = base64.b64encode(thumb_bytes).decode("ascii")
    data_url = f"data:{mime};base64,{b64}"
    with _inline_cache_lock:
        _inline_cache[cache_key] = data_url
    logger.info(
        "to_inline_data_url: inlined %s (raw=%d → thumb=%d, %s)",
        storage_path, len(raw), len(thumb_bytes), mime,
    )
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
        # Raised by google-cloud-storage when creds lack a private key
        # (e.g. user creds via `gcloud auth application-default login`).
        # Expected on local dev; fall through quietly.
        logger.debug("ensure_firebase_token: SA can't sign; trying metadata token for %s", storage_path)
    except Exception:
        logger.warning("ensure_firebase_token: signing failed for %s; trying metadata token", url, exc_info=True)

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
        logger.warning("ensure_firebase_token: token fallback failed for %s — returning original URL", url, exc_info=True)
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

    image_bytes = base64.b64decode(raw_b64)
    logger.info("Uploading %d bytes to %s", len(image_bytes), storage_path)
    blob.upload_from_string(image_bytes, content_type=mime_type)
    token = _attach_download_token(blob)

    encoded_path = quote(storage_path, safe="")
    base_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
    return f"{base_url}&token={token}" if token else base_url


def upload_from_url(
    workspace_id: str,
    source_url: str,
    *,
    prefix: str = "logo",
) -> str | None:
    """Download a media file from *source_url* and upload it to Firebase Storage.

    Supports images, PDFs, and videos. Returns the public download URL, or None on failure.
    """
    try:
        resp = httpx.get(source_url, timeout=60, follow_redirects=True)
        resp.raise_for_status()
        data = resp.content

        content_type = resp.headers.get("content-type", "application/octet-stream").split(";")[0].strip().lower()

        # Size limits: 100 MB for PDFs/videos (LinkedIn doc cap), 10 MB for images
        is_pdf = content_type == "application/pdf" or source_url.lower().split("?")[0].endswith(".pdf")
        is_video = content_type.startswith("video/")
        max_size = 100 * 1024 * 1024 if (is_pdf or is_video) else 10 * 1024 * 1024
        if len(data) < 100 or len(data) > max_size:
            logger.warning("Invalid file size from %s: %d bytes (max %d)", source_url, len(data), max_size)
            return None

        url_path = urlparse(source_url).path
        ext_match = re.search(r"\.(jpg|jpeg|png|gif|webp|svg|pdf|mp4|mov|webm|avi|m4v)$", url_path, re.IGNORECASE)
        if ext_match:
            ext = ext_match.group(1).lower()
        elif is_pdf:
            ext = "pdf"
        elif is_video:
            ext = content_type.split("/")[1] if "/" in content_type else "mp4"
        else:
            ext = content_type.split("/")[1] if "/" in content_type else "png"

        file_name = f"{prefix}-{int(time.time() * 1000)}.{ext}"
        storage_path = f"workspaces/{workspace_id}/media/{file_name}"

        bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
        blob = bucket.blob(storage_path)
        blob.upload_from_string(data, content_type=content_type)
        token = _attach_download_token(blob)

        encoded_path = quote(storage_path, safe="")
        base_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
        download_url = f"{base_url}&token={token}" if token else base_url

        logger.info("Uploaded %s to Storage: %s", source_url, download_url)
        return download_url
    except Exception:
        logger.exception("Failed to upload file from %s", source_url)
        return None
