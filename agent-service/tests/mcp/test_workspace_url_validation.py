"""`update_workspace` refuses non-https website/logo values."""

import pytest

from app.mcp import server


@pytest.mark.parametrize(
    "value,ok",
    [
        ("https://antwork.io", True),
        ("https://cdn.example.com/logo.png?v=2", True),
        ("http://example.com", False),
        ("https://localhost/", False),
        ("https://example.", False),
        ("javascript:alert(1)", False),
        ("file:///etc/passwd", False),
        ("https://" + "a" * 2050 + ".com", False),
    ],
)
def test_is_https_url(value, ok):
    assert server._is_https_url(value) is ok


@pytest.mark.parametrize(
    "value,expected",
    [(None, None), ("", ""), ("  antwork.io ", "https://antwork.io"), ("http://x.com", "http://x.com")],
)
def test_with_https(value, expected):
    assert server._with_https(value) == expected
