"""The stored side of a self-hosted connection.

One document per connection in `self_hosted_connections/{id}`:

- `instanceUrl`: the instance's MCP endpoint, as `normalize_instance_url` made it;
- `sealedKey`: the API key, sealed (`app/relay/sealed.py`); never stored in
  clear, and no hash of it is stored either;
- `keyId`: the key's public half (`ak_<keyId>_...`), never the secret. A
  disconnect that presents the key finds its candidates by it, then opens each
  sealed key and compares in constant time;
- `instanceVersion`, `createdAt`.

Nothing relayed is stored: no request, no answer, no tool name.

The grant of a connection names it as its subject (`selfhosted:<id>`), so
deleting the document ends the grant: the relay answers 401 on the next
request and a refresh is refused (`oauth/router.py`).
"""

from __future__ import annotations

import hmac
import logging
import re
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone

from google.cloud.firestore_v1 import DELETE_FIELD

from app.firestore.client import get_db
from app.relay import sealed

logger = logging.getLogger(__name__)

COLLECTION = "self_hosted_connections"
SUBJECT_PREFIX = "selfhosted:"
SEAL_LABEL = "self-hosted-api-key"

# A connection read is reused this long per instance of this service, so a busy
# connection costs one read every few seconds. A deletion reaches every
# instance within this window.
_CACHE_SECONDS = 10.0
# An instance's REST API key: `API_KEY_PATTERN` in src/lib/api-keys/types.ts.
API_KEY_PATTERN = re.compile(r"^ak_([0-9a-f]{16})_[A-Za-z0-9_-]{43}$")
_MAX_CACHE_ENTRIES = 5_000


class SealingUnavailable(RuntimeError):
    """Neither `DATA_ENCRYPTION_KEYS` nor `MCP_CONNECT_SECRET` is configured."""


@dataclass(frozen=True)
class Connection:
    id: str
    endpoint: str
    api_key: str


_cache: dict[str, tuple[float, Connection | None]] = {}
_lock = threading.Lock()


def clear_cache() -> None:
    """Test seam."""
    with _lock:
        _cache.clear()


def subject_for(connection_id: str) -> str:
    return f"{SUBJECT_PREFIX}{connection_id}"


def connection_id_of(subject: object) -> str | None:
    """The connection a grant's subject names, or None for a Firebase user."""
    if isinstance(subject, str) and subject.startswith(SUBJECT_PREFIX):
        rest = subject[len(SUBJECT_PREFIX):]
        return rest if rest and "/" not in rest else None
    return None


def _key_id(api_key: str) -> str:
    # `ak_<16 hex>_<secret>`: the public half only.
    match = API_KEY_PATTERN.match(api_key)
    return match.group(1) if match else ""


def create_connection(endpoint: str, api_key: str, instance_version: str) -> str:
    """Store a new connection and return its id. Raises `SealingUnavailable`."""
    sealed_key = sealed.seal(SEAL_LABEL, api_key)
    if not sealed_key:
        raise SealingUnavailable("no encryption key configured")
    connection_id = secrets.token_urlsafe(18)
    get_db().collection(COLLECTION).document(connection_id).set({
        "instanceUrl": endpoint,
        "sealedKey": sealed_key,
        "keyId": _key_id(api_key),
        "instanceVersion": instance_version,
        "createdAt": datetime.now(timezone.utc),
    })
    return connection_id


def get_connection(connection_id: str) -> Connection | None:
    """The connection with its key opened, or None if it is gone or unreadable."""
    now = time.monotonic()
    with _lock:
        cached = _cache.get(connection_id)
    if cached and cached[0] > now:
        return cached[1]
    doc = get_db().collection(COLLECTION).document(connection_id).get()
    connection: Connection | None = None
    if doc.exists:
        data = doc.to_dict() or {}
        api_key = sealed.open_sealed(SEAL_LABEL, data.get("sealedKey"))
        endpoint = data.get("instanceUrl")
        if api_key and isinstance(endpoint, str):
            connection = Connection(connection_id, endpoint, api_key)
        else:
            # A key no configured secret opens: the connection cannot work, and
            # the person reconnects. Counted by the caller as `key_unreadable`.
            logger.warning("[relay] connection %s holds a key no configured secret opens", connection_id)
    with _lock:
        if len(_cache) >= _MAX_CACHE_ENTRIES:
            _cache.clear()
        _cache[connection_id] = (now + _CACHE_SECONDS, connection)
    return connection


def connection_exists(connection_id: str) -> bool:
    return get_db().collection(COLLECTION).document(connection_id).get().exists


def delete_connection(connection_id: str) -> bool:
    """Delete the connection and its sealed key. True when there was one."""
    with _lock:
        _cache.pop(connection_id, None)
    ref = get_db().collection(COLLECTION).document(connection_id)
    existed = ref.get().exists
    if existed:
        ref.delete()
    return existed


def end_connection(connection_id: str) -> bool:
    """Delete the connection's stored key and keep the record. True when it held one.

    For a connection that will not be relayed any more (`switch.py`): no
    credential for someone else's server stays here, while the record keeps the
    grant alive, so each later request can still be told why. A record with no
    key opens as no connection (`get_connection`), and a revoke deletes it.
    """
    with _lock:
        _cache.pop(connection_id, None)
    ref = get_db().collection(COLLECTION).document(connection_id)
    data = ref.get().to_dict()
    if not data or "sealedKey" not in data:
        return False
    ref.update({
        "sealedKey": DELETE_FIELD,
        "keyId": DELETE_FIELD,
        "endedAt": datetime.now(timezone.utc),
    })
    return True


def delete_connections_for_key(endpoint: str, api_key: str) -> list[str]:
    """Delete every connection of this instance that uses this key; their ids.

    Candidates by the key's public half, then the sealed key itself compared in
    constant time: a key with the same id and another secret deletes nothing.
    """
    deleted: list[str] = []
    key_id = _key_id(api_key)
    if not key_id:
        return deleted
    query = get_db().collection(COLLECTION).where("keyId", "==", key_id).limit(50)
    for doc in query.stream():
        data = doc.to_dict() or {}
        if data.get("instanceUrl") != endpoint:
            continue
        stored = sealed.open_sealed(SEAL_LABEL, data.get("sealedKey")) or ""
        if not hmac.compare_digest(stored.encode(), api_key.encode()):
            continue
        with _lock:
            _cache.pop(doc.id, None)
        doc.reference.delete()
        deleted.append(doc.id)
    return deleted
