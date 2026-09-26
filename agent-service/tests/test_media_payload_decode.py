"""decode_media_base64: repair what is harmless, refuse what is cut off.

Regression for 2026-09-26, when `upload_media_inline` answered a user's image
with a bare "Failed to upload media" and filed `binascii.Error: Incorrect
padding` as an `$exception`.
"""

import base64
from io import BytesIO

import pytest
from PIL import Image

from app.storage.firebase_storage import InvalidMediaPayload, decode_media_base64


def _png_bytes() -> bytes:
    buf = BytesIO()
    Image.new("RGB", (8, 8), (200, 30, 30)).save(buf, format="PNG")
    return buf.getvalue()


PNG = _png_bytes()
B64 = base64.b64encode(PNG).decode("ascii")


def test_valid_payload_round_trips():
    assert decode_media_base64(B64, "image/png") == PNG


def test_missing_padding_is_repaired():
    stripped = B64.rstrip("=")
    assert stripped != B64, "fixture must actually carry padding"
    assert decode_media_base64(stripped, "image/png") == PNG


def test_line_breaks_and_urlsafe_alphabet_are_accepted():
    urlsafe = base64.urlsafe_b64encode(PNG).decode("ascii")
    wrapped = "\n".join(urlsafe[i : i + 60] for i in range(0, len(urlsafe), 60))
    assert decode_media_base64(wrapped, "image/png") == PNG


def test_length_one_mod_four_is_refused():
    bad = B64.rstrip("=")
    bad = bad[: len(bad) - (len(bad) % 4) + 1]
    with pytest.raises(InvalidMediaPayload):
        decode_media_base64(bad, "image/png")


def test_truncated_image_is_refused_even_when_base64_is_valid():
    cut = base64.b64encode(PNG[: len(PNG) // 2]).decode("ascii")
    with pytest.raises(InvalidMediaPayload):
        decode_media_base64(cut, "image/png")


def test_non_base64_characters_are_refused():
    with pytest.raises(InvalidMediaPayload):
        decode_media_base64("not*base64!!", "image/png")


def test_non_image_mime_skips_image_verification():
    pdf = b"%PDF-1.4 minimal"
    assert decode_media_base64(base64.b64encode(pdf).decode(), "application/pdf") == pdf
