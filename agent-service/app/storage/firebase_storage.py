"""Firebase Storage operations for image upload."""

from __future__ import annotations

import base64
import logging
import re
import time
from urllib.parse import quote, urlparse

import httpx
from firebase_admin import storage

from app.config import FIREBASE_STORAGE_BUCKET

logger = logging.getLogger(__name__)


def _strip_data_uri(data: str) -> tuple[str, str | None]:
    """Strip data URI prefix (e.g. 'data:image/png;base64,...') and return (raw_b64, detected_mime)."""
    match = re.match(r"^data:([^;]+);base64,", data)
    if match:
        return data[match.end():], match.group(1)
    return data, None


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
    file_name = f"ai-generated-{int(time.time() * 1000)}.{ext}"
    storage_path = f"workspaces/{workspace_id}/media/{file_name}"

    bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
    blob = bucket.blob(storage_path)

    image_bytes = base64.b64decode(raw_b64)
    logger.info("Uploading %d bytes to %s", len(image_bytes), storage_path)
    blob.upload_from_string(image_bytes, content_type=mime_type)

    encoded_path = quote(storage_path, safe="")
    return f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"


def upload_video_to_storage(
    workspace_id: str,
    video_bytes: bytes,
    mime_type: str = "video/mp4",
) -> str:
    """Upload raw video bytes to Firebase Storage and return a public URL."""
    ext = mime_type.split("/")[1] if "/" in mime_type else "mp4"
    file_name = f"ai-generated-{int(time.time() * 1000)}.{ext}"
    storage_path = f"workspaces/{workspace_id}/media/{file_name}"

    bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
    blob = bucket.blob(storage_path)

    logger.info("Uploading %d video bytes to %s", len(video_bytes), storage_path)
    blob.upload_from_string(video_bytes, content_type=mime_type)

    encoded_path = quote(storage_path, safe="")
    return f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"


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

        encoded_path = quote(storage_path, safe="")
        download_url = f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"

        logger.info("Uploaded %s to Storage: %s", source_url, download_url)
        return download_url
    except Exception:
        logger.exception("Failed to upload file from %s", source_url)
        return None
