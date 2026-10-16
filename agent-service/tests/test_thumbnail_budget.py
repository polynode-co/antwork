"""The inlined-preview size budget.

`to_inline_data_url` has always documented "~30-80 KB per preview" and never
enforced it. On 2026-08-30 a LinkedIn avatar with an alpha channel took the
PNG branch and encoded to 231 KB. Every account-aware MCP tool carries one of
these per connected account, and the result ships twice — once as the JSON
text block, once as `structuredContent` — so two accounts was enough to push
`list_social_accounts` past ChatGPT's tool-result cap. The tool succeeded and
the model received nothing, then re-called in a loop.
"""

from __future__ import annotations

import base64
from io import BytesIO

import pytest

from app.storage import firebase_storage as fs

Image = pytest.importorskip("PIL.Image")


def _decode(data_url: str) -> tuple[str, bytes]:
    head, b64 = data_url.split(",", 1)
    mime = head.removeprefix("data:").removesuffix(";base64")
    return mime, base64.b64decode(b64)


def _photo(mode: str, size: tuple[int, int] = (900, 900)) -> bytes:
    """Noise, so it does not compress away and the budget actually bites."""
    import random

    rnd = random.Random(0)
    img = Image.new(mode, size)
    img.putdata(
        [
            tuple(rnd.randrange(256) for _ in range(len(mode)))
            for _ in range(size[0] * size[1])
        ]
    )
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _flat_logo(size: tuple[int, int] = (256, 256)) -> bytes:
    """A transparent logo: cheap as PNG, and worth keeping as one."""
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    for x in range(40, 200):
        for y in range(40, 200):
            img.putpixel((x, y), (255, 109, 31, 255))
    buf = BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class TestThumbnailBudget:
    def test_alpha_photo_stays_under_budget(self):
        """The regression. This is the shape that encoded to 231 KB."""
        out = fs._encode_image_bytes(_photo("RGBA"), "avatar.png")
        assert out is not None
        mime, raw = _decode(out)
        assert len(raw) <= fs._THUMBNAIL_MAX_BYTES, f"{len(raw)} B"
        # Only a format change gets it under; PNG of a photo cannot.
        assert mime == "image/jpeg"

    def test_opaque_photo_stays_under_budget(self):
        out = fs._encode_image_bytes(_photo("RGB"), "avatar.jpg")
        assert out is not None
        mime, raw = _decode(out)
        assert len(raw) <= fs._THUMBNAIL_MAX_BYTES
        assert mime == "image/jpeg"

    def test_cheap_transparency_is_preserved(self):
        """Flattening is a real cost, so pay it only when the budget forces it.

        Most logos are flat colour and compress to a few KB as PNG.
        """
        out = fs._encode_image_bytes(_flat_logo(), "logo.png")
        assert out is not None
        mime, raw = _decode(out)
        assert mime == "image/png"
        assert len(raw) <= fs._THUMBNAIL_MAX_BYTES

    def test_undecodable_input_returns_none(self):
        assert fs._encode_image_bytes(b"not an image at all", "x.png") is None

    def test_budget_matches_the_documented_ceiling(self):
        """The docstring says ~30-80 KB. Keep the constant honest."""
        assert fs._THUMBNAIL_MAX_BYTES == 80 * 1024


class TestInlineAvatarsFlag:
    """`get_workspace_social_accounts` must be able to skip the inlining."""

    def test_signature_accepts_the_flag_keyword_only(self):
        import inspect

        from app.firestore.social_accounts import get_workspace_social_accounts

        sig = inspect.signature(get_workspace_social_accounts)
        param = sig.parameters["inline_avatars"]
        assert param.kind is inspect.Parameter.KEYWORD_ONLY
        # Defaults to the old behaviour, so a non-MCP caller is unaffected.
        assert param.default is True


class TestInlinePreviewsFlag:
    """The media library carries the same weight as avatars, eight times over.

    One prd `list_media` on 2026-08-30 inlined 48 thumbnails totalling 1.5 MB,
    for a ChatGPT session that cannot render the gallery iframe at all.
    """

    def test_workspace_media_accepts_the_flag_keyword_only(self):
        import inspect

        from app.firestore.posts import get_workspace_media

        param = inspect.signature(get_workspace_media).parameters["inline_previews"]
        assert param.kind is inspect.Parameter.KEYWORD_ONLY
        assert param.default is True

    def test_media_by_id_accepts_the_flag_keyword_only(self):
        import inspect

        from app.firestore.posts import get_media_by_id

        param = inspect.signature(get_media_by_id).parameters["inline_previews"]
        assert param.kind is inspect.Parameter.KEYWORD_ONLY
        assert param.default is True

    def test_no_tool_inlines_previews(self):
        """Avatars and media previews were for MCP-App iframes, which are gone.

        Every MCP read passes `inline_previews=False` / `inline_avatars=False`
        now, so there is no host predicate left to drift.
        """
        from pathlib import Path

        from app.mcp import server

        source = Path(server.__file__).read_text()
        assert not hasattr(server, "_inline_previews_for_host")
        assert "inline_previews=True" not in source and "inline_avatars=True" not in source
