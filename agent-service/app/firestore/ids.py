"""Whether a string can name a Firestore document at all."""

from __future__ import annotations

from typing import Any


def is_document_id(value: Any) -> bool:
    """The Python twin of `isDocumentId` (`src/lib/firestore-ids.ts`).

    Firestore raises on some ids instead of reporting them missing: a `/` makes
    the id a path (`ValueError`), and `__name__` ids are reserved. AI clients
    pass links and placeholders where an id goes, so a lookup by a caller's id
    answers such a value as missing before Firestore is asked.
    """
    if not isinstance(value, str) or not value:
        return False
    if value in (".", "..") or "/" in value:
        return False
    if len(value) >= 4 and value.startswith("__") and value.endswith("__"):
        return False
    return len(value.encode("utf-8", "surrogatepass")) <= 1500
