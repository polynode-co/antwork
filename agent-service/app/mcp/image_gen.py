"""Image generation for MCP tools using Vertex AI Gemini."""

from __future__ import annotations

import base64
import logging

from google import genai
from google.genai import types

from app.config import GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION

logger = logging.getLogger(__name__)

IMAGE_MODEL = "gemini-3.1-flash-image-preview"


def generate_image(
    *,
    prompt: str,
    reference_image_base64: str | None = None,
    reference_mime_type: str | None = None,
    aspect_ratio: str | None = None,
) -> tuple[str, str] | None:
    """Generate an image using Vertex AI Gemini.

    Returns (base64_data, mime_type) on success, or None on failure.
    """
    client = genai.Client(
        vertexai=True,
        project=GOOGLE_CLOUD_PROJECT,
        location=GOOGLE_CLOUD_LOCATION,
    )

    contents: list[types.Content] = []
    parts: list[types.Part] = []

    # Inject reference image if provided
    if reference_image_base64 and reference_mime_type:
        parts.append(
            types.Part(
                inline_data=types.Blob(
                    data=base64.b64decode(reference_image_base64),
                    mime_type=reference_mime_type,
                )
            )
        )
        parts.append(types.Part(text=f"Using this image as reference, {prompt}"))
    else:
        parts.append(types.Part(text=prompt))

    contents.append(types.Content(role="user", parts=parts))

    config = types.GenerateContentConfig(
        response_modalities=["IMAGE"],
    )

    try:
        response = client.models.generate_content(
            model=IMAGE_MODEL,
            contents=contents,
            config=config,
        )

        # Extract image from response
        for candidate in response.candidates or []:
            content = getattr(candidate, "content", None)
            if not content:
                continue
            for part in content.parts or []:
                inline_data = getattr(part, "inline_data", None)
                if inline_data and inline_data.data:
                    mime_type = inline_data.mime_type or "image/png"
                    if mime_type.startswith("image/"):
                        data = inline_data.data
                        if isinstance(data, bytes):
                            data = base64.b64encode(data).decode("utf-8")
                        return data, mime_type

        # Fallback: check response.content directly
        if hasattr(response, "content") and response.content:
            for part in response.content.parts or []:
                inline_data = getattr(part, "inline_data", None)
                if inline_data and inline_data.data:
                    mime_type = inline_data.mime_type or "image/png"
                    if mime_type.startswith("image/"):
                        data = inline_data.data
                        if isinstance(data, bytes):
                            data = base64.b64encode(data).decode("utf-8")
                        return data, mime_type

        logger.warning("[MCP image_gen] No image found in model response")
        return None

    except Exception:
        logger.exception("[MCP image_gen] Failed to generate image")
        return None
