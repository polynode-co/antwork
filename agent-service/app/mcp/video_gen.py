"""Video generation for MCP tools using Vertex AI Veo 3.1 Lite."""

from __future__ import annotations

import logging
import time

from google import genai
from google.genai import types

from app.config import GOOGLE_CLOUD_PROJECT, GOOGLE_CLOUD_LOCATION

logger = logging.getLogger(__name__)

VIDEO_MODEL = "veo-3.1-lite-generate-001"

# Veo operations are long-running. Poll until done or timeout.
POLL_INTERVAL_SECONDS = 10
MAX_POLL_SECONDS = 600  # 10 minutes


def generate_video(
    *,
    prompt: str,
    aspect_ratio: str | None = None,
    duration_seconds: int | None = None,
    resolution: str | None = None,
    generate_audio: bool | None = None,
    negative_prompt: str | None = None,
    person_generation: str | None = None,
    seed: int | None = None,
) -> tuple[bytes, str] | None:
    """Generate a video using Vertex AI Veo 3.1 Lite.

    Returns (video_bytes, mime_type) on success, or None on failure.

    Args:
        prompt: Text description of the video to generate.
        aspect_ratio: "16:9" (landscape) or "9:16" (portrait). Defaults to model default.
        duration_seconds: Clip duration. Veo 3.1 Lite supports 4–8s.
        resolution: "720p" or "1080p". Defaults to "720p".
        generate_audio: Whether to generate audio track. Defaults to True.
        negative_prompt: Things to avoid in the generated video.
        person_generation: One of "allow_all", "allow_adult", "dont_allow".
        seed: Random seed for reproducibility.
    """
    client = genai.Client(
        vertexai=True,
        project=GOOGLE_CLOUD_PROJECT,
        location=GOOGLE_CLOUD_LOCATION,
    )

    source = types.GenerateVideosSource(prompt=prompt)

    config_kwargs: dict = {
        "number_of_videos": 1,
    }
    if aspect_ratio:
        config_kwargs["aspect_ratio"] = aspect_ratio
    if duration_seconds is not None:
        # Clamp to model's supported range (4–8s for Veo 3.1 Lite)
        config_kwargs["duration_seconds"] = max(4, min(int(duration_seconds), 8))
    if resolution:
        config_kwargs["resolution"] = resolution
    if generate_audio is not None:
        config_kwargs["generate_audio"] = bool(generate_audio)
    if negative_prompt:
        config_kwargs["negative_prompt"] = negative_prompt
    if person_generation:
        config_kwargs["person_generation"] = person_generation
    if seed is not None:
        config_kwargs["seed"] = int(seed)

    config = types.GenerateVideosConfig(**config_kwargs)

    try:
        operation = client.models.generate_videos(
            model=VIDEO_MODEL,
            source=source,
            config=config,
        )
    except Exception:
        logger.exception("[MCP video_gen] Failed to start generation")
        return None

    # Poll for completion
    started = time.monotonic()
    while not getattr(operation, "done", False):
        if time.monotonic() - started > MAX_POLL_SECONDS:
            logger.warning("[MCP video_gen] Timed out waiting for video generation")
            return None
        time.sleep(POLL_INTERVAL_SECONDS)
        try:
            operation = client.operations.get(operation)
        except Exception:
            logger.exception("[MCP video_gen] Failed to poll operation")
            return None

    # Extract video bytes from operation.result.generated_videos
    try:
        response = getattr(operation, "result", None)
        if not response:
            logger.warning("[MCP video_gen] Operation has no result")
            return None

        generated_videos = getattr(response, "generated_videos", None) or []
        if not generated_videos:
            logger.warning("[MCP video_gen] No videos in response")
            return None

        first = generated_videos[0]
        video = getattr(first, "video", None)
        if video is None:
            logger.warning("[MCP video_gen] generated_videos[0] has no .video")
            return None

        mime_type = getattr(video, "mime_type", None) or "video/mp4"

        # Try inline bytes first
        video_bytes: bytes | None = getattr(video, "video_bytes", None)

        # Fallback: download via files API (when SDK returns a File reference)
        if not video_bytes:
            try:
                downloaded = client.files.download(file=video)
                video_bytes = (
                    downloaded
                    if isinstance(downloaded, (bytes, bytearray))
                    else getattr(downloaded, "data", None)
                )
            except Exception:
                logger.exception("[MCP video_gen] files.download failed")

        if not video_bytes:
            logger.warning("[MCP video_gen] Could not extract video bytes")
            return None

        return bytes(video_bytes), mime_type
    except Exception:
        logger.exception("[MCP video_gen] Failed to extract video from response")
        return None
