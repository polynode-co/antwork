"""Firestore-backed ADK SessionService.

Stores sessions and events in Firestore collections, providing persistent
multi-turn conversation memory without external infrastructure.

Collections:
  agent_sessions/{session_id}           — session metadata + state
  agent_sessions/{session_id}/events/*  — chronological ADK events
"""

from __future__ import annotations

import logging
import time
from typing import Any, Optional

from google.adk.events import Event
from google.adk.sessions.base_session_service import (
    BaseSessionService,
    GetSessionConfig,
    ListSessionsResponse,
)
from google.adk.sessions.session import Session
from google.cloud.firestore_v1 import SERVER_TIMESTAMP
from google.cloud.firestore_v1.base_query import FieldFilter

from .client import get_db

logger = logging.getLogger(__name__)

COLLECTION = "agent_sessions"


class FirestoreSessionService(BaseSessionService):
    """Persist ADK sessions in Firestore.

    Each session is a document in agent_sessions/ with events in a subcollection.
    The runner calls append_event() after each turn, which stores the event and
    updates session state atomically.
    """

    async def create_session(
        self,
        *,
        app_name: str,
        user_id: str,
        state: Optional[dict[str, Any]] = None,
        session_id: Optional[str] = None,
        **kwargs: Any,
    ) -> Session:
        db = get_db()
        now = time.time()

        if session_id:
            # Check if session already exists
            doc_ref = db.collection(COLLECTION).document(session_id)
            if doc_ref.get().exists:
                # Resume existing session
                return await self.get_session(
                    app_name=app_name, user_id=user_id, session_id=session_id
                )  # type: ignore[return-value]
        else:
            doc_ref = db.collection(COLLECTION).document()
            session_id = doc_ref.id

        doc_data = {
            "app_name": app_name,
            "user_id": user_id,
            "session_state": state or {},
            "update_time": SERVER_TIMESTAMP,
            "update_time_float": now,
        }
        doc_ref.set(doc_data)

        logger.info("[Session] Created session %s for user %s", session_id, user_id)
        return Session(
            id=session_id,
            app_name=app_name,
            user_id=user_id,
            state=state or {},
            events=[],
            last_update_time=now,
        )

    async def get_session(
        self,
        *,
        app_name: str,
        user_id: str,
        session_id: str,
        config: Optional[GetSessionConfig] = None,
    ) -> Optional[Session]:
        db = get_db()
        doc_ref = db.collection(COLLECTION).document(session_id)
        doc = doc_ref.get()

        if not doc.exists:
            return None

        data = doc.to_dict() or {}

        # Fetch events from subcollection
        events_query = doc_ref.collection("events").order_by("timestamp")

        if config and config.after_timestamp:
            events_query = events_query.where(
                filter=FieldFilter("timestamp", ">=", config.after_timestamp)
            )

        event_docs = list(events_query.stream())

        if config and config.num_recent_events:
            event_docs = event_docs[-config.num_recent_events:]

        events: list[Event] = []
        for edoc in event_docs:
            try:
                event_data = edoc.to_dict() or {}
                raw = event_data.get("data", {})
                events.append(Event.model_validate(raw))
            except Exception as e:
                logger.warning("[Session] Failed to deserialize event %s: %s", edoc.id, e)

        update_time = data.get("update_time_float", 0.0)

        return Session(
            id=session_id,
            app_name=data.get("app_name", app_name),
            user_id=data.get("user_id", user_id),
            state=data.get("session_state", {}),
            events=events,
            last_update_time=update_time,
        )

    async def list_sessions(
        self,
        *,
        app_name: str,
        user_id: Optional[str] = None,
    ) -> ListSessionsResponse:
        db = get_db()
        query = db.collection(COLLECTION).where(
            filter=FieldFilter("app_name", "==", app_name)
        )
        if user_id:
            query = query.where(filter=FieldFilter("user_id", "==", user_id))

        sessions = []
        for doc in query.stream():
            data = doc.to_dict() or {}
            sessions.append(
                Session(
                    id=doc.id,
                    app_name=data.get("app_name", app_name),
                    user_id=data.get("user_id", ""),
                    state={},
                    events=[],  # list_sessions doesn't include events
                    last_update_time=data.get("update_time_float", 0.0),
                )
            )
        return ListSessionsResponse(sessions=sessions)

    async def delete_session(
        self,
        *,
        app_name: str,
        user_id: str,
        session_id: str,
    ) -> None:
        db = get_db()
        doc_ref = db.collection(COLLECTION).document(session_id)

        # Delete events subcollection
        for edoc in doc_ref.collection("events").stream():
            edoc.reference.delete()

        doc_ref.delete()
        logger.info("[Session] Deleted session %s", session_id)

    async def append_event(self, session: Session, event: Event) -> Event:
        # Let base class handle state delta application
        event = await super().append_event(session, event)

        db = get_db()
        doc_ref = db.collection(COLLECTION).document(session.id)
        now = time.time()

        # Store event in subcollection
        event_data = event.model_dump(exclude_none=True, mode="json")
        doc_ref.collection("events").document(event.id).set({
            "data": event_data,
            "timestamp": event.timestamp,
        })

        # Update session state and timestamp
        # Filter out temp: keys — they shouldn't be persisted
        persistent_state = {
            k: v for k, v in session.state.items() if not k.startswith("temp:")
        }
        doc_ref.update({
            "session_state": persistent_state,
            "update_time": SERVER_TIMESTAMP,
            "update_time_float": now,
        })

        session.last_update_time = now
        return event
