"""An error status with a non-JSON body keeps its status in `nextjs_client._call`.

The platform in front of the app answers a 502 or 503 with an HTML page. The
status is the answer (an `InternalServerError` like the timeout's 504), logged
without `exc_info` so no `$exception` is filed for a parse error. A 200 whose
body is not JSON is still our failure and raises as before.
"""

from __future__ import annotations

import json
import logging

import httpx
import pytest

from app.mcp import nextjs_client

URL = "http://next/api/internal/x"


def _answer(monkeypatch, status: int, body: str, content_type: str = "text/html"):
    def post(*_args, **_kwargs):
        return httpx.Response(status, text=body, headers={"content-type": content_type}, request=httpx.Request("POST", URL))

    monkeypatch.setattr(nextjs_client.httpx, "post", post)
    monkeypatch.setattr(nextjs_client, "_get_headers", lambda: {})


@pytest.mark.parametrize("status", [502, 503])
def test_a_gateway_page_is_an_internal_server_error_with_its_status(monkeypatch, caplog, status):
    _answer(monkeypatch, status, "<html><body>Bad Gateway</body></html>")
    with caplog.at_level(logging.DEBUG, logger=nextjs_client.__name__):
        with pytest.raises(nextjs_client.InternalServerError) as caught:
            nextjs_client._call(URL, {})
    assert caught.value.status_code == status
    assert not isinstance(caught.value.__cause__, json.JSONDecodeError)
    assert caught.value.__suppress_context__
    assert caplog.records
    assert all(record.exc_info is None for record in caplog.records)


def test_a_200_with_a_body_that_is_not_json_still_raises_as_before(monkeypatch, caplog):
    _answer(monkeypatch, 200, "<html>not json</html>")
    with caplog.at_level(logging.DEBUG, logger=nextjs_client.__name__):
        with pytest.raises(RuntimeError) as caught:
            nextjs_client._call(URL, {})
    assert not isinstance(caught.value, nextjs_client.InternalServerError)
    assert "status 200" in str(caught.value)
    assert any(record.exc_info for record in caplog.records)


def test_a_json_error_body_keeps_its_message(monkeypatch):
    _answer(monkeypatch, 500, json.dumps({"error": "Something failed"}), "application/json")
    with pytest.raises(nextjs_client.InternalServerError) as caught:
        nextjs_client._call(URL, {})
    assert caught.value.status_code == 500
    assert str(caught.value) == "Something failed"
