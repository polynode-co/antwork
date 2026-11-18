"""Mend request bodies carrying a lone UTF-16 surrogate escape.

Some models write an emoji as a broken JSON escape: half of a surrogate pair
(`"\\ud83e"`) with nothing after it. Python's `json` accepts that; the MCP SDK
parses with `pydantic_core.from_json`, which refuses it and answers HTTP 400
"Parse error" before any tool runs. On 2026-11-18 that cost a Google
Antigravity user two `create_post` calls for a post full of emoji, and filed
an `$exception` for a request our code never saw.

The broken half carries no character, so it becomes U+FFFD and the call goes
through with the rest of the text intact.
"""

from __future__ import annotations

import json
import re

import pydantic_core

# A `\uD800`-`\uDFFF` escape: the only shape of body this module touches.
_SURROGATE_ESCAPE = re.compile(rb"\\u[dD][89a-fA-F][0-9a-fA-F]{2}")


def _mend(value: object) -> object:
    if isinstance(value, str):
        # A valid pair is already one character in a Python str; only a lone
        # half is left as a surrogate, and `replace` turns it into U+FFFD.
        return value.encode("utf-16", "surrogatepass").decode("utf-16", "replace")
    if isinstance(value, list):
        return [_mend(v) for v in value]
    if isinstance(value, dict):
        return {_mend(k): _mend(v) for k, v in value.items()}
    return value


def mend_lone_surrogates(body: bytes, parsed: object) -> bytes:
    """`body`, re-encoded without lone surrogates if the SDK would refuse it.

    `parsed` is the body as `json.loads` read it (None when it is not JSON).
    Returns `body` untouched in every other case, including any body the SDK
    already accepts.
    """
    if parsed is None or not _SURROGATE_ESCAPE.search(body):
        return body
    try:
        pydantic_core.from_json(body)
        return body
    except ValueError:
        # error-reporting: log-only — the refusal is what this mends; the call goes on.
        return json.dumps(_mend(parsed), ensure_ascii=False).encode("utf-8")
