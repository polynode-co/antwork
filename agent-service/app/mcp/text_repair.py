"""Strings an MCP tool can always serialize.

A JSON string may carry a UTF-16 surrogate escape on its own (`"\\ud83d"`, half
an emoji a client cut in two). Python decodes it to a lone surrogate, which
encodes to no UTF-8 at all: the tool did its work, then the result failed with
"Error serializing to JSON: UnicodeEncodeError … surrogates not allowed". In
prd (2026-11-01) a Claude Code session migrating a queue saw that four times on
create_post, retried each, and left duplicate drafts, since every one of those
posts had been written.

`repair` makes a string valid Unicode: a surrogate pair that arrived as two
code points becomes the one character it encodes, and a half left alone is
dropped (no platform can show it).
"""

from __future__ import annotations

import re
from typing import Any

_SURROGATE = re.compile("[\ud800-\udfff]")


def repair_text(value: str) -> str:
    if not _SURROGATE.search(value):
        return value
    return value.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "ignore")


def repair(value: Any) -> Any:
    """`value` with every string in it, keys too, made valid Unicode.

    Only strings, lists, tuples and dicts are walked; anything else (a Pydantic
    model, a number) comes back as it is. Unchanged containers are returned as
    the same object, so the common case allocates nothing.
    """
    if isinstance(value, str):
        return repair_text(value)
    if isinstance(value, dict):
        fixed = {repair(k): repair(v) for k, v in value.items()}
        return value if all(a is b for a, b in zip(value.values(), fixed.values())) and list(value) == list(fixed) else fixed
    if isinstance(value, (list, tuple)):
        items = [repair(v) for v in value]
        if all(a is b for a, b in zip(value, items)):
            return value
        return type(value)(items) if isinstance(value, tuple) else items
    return value
