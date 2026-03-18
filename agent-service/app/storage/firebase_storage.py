"""Firebase Storage operations for image upload."""

from __future__ import annotations

import base64
import time
from urllib.parse import quote

from firebase_admin import storage

from app.config import FIREBASE_STORAGE_BUCKET


def upload_image_to_storage(
    workspace_id: str,
    image_base64: str,
    mime_type: str = "image/png",
) -> str:
    """Upload a base64-encoded image to Firebase Storage and return a public URL."""
    ext = mime_type.split("/")[1] if "/" in mime_type else "png"
    file_name = f"ai-generated-{int(time.time() * 1000)}.{ext}"
    storage_path = f"workspaces/{workspace_id}/media/{file_name}"

    bucket = storage.bucket(FIREBASE_STORAGE_BUCKET)
    blob = bucket.blob(storage_path)

    image_bytes = base64.b64decode(image_base64)
    blob.upload_from_string(image_bytes, content_type=mime_type)

    encoded_path = quote(storage_path, safe="")
    return f"https://firebasestorage.googleapis.com/v0/b/{bucket.name}/o/{encoded_path}?alt=media"
