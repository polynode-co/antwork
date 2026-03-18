"""SSE event loop: ADK events -> SSE JSON matching the frontend format."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
from typing import AsyncGenerator

import httpx
from google.adk.agents.context_cache_config import ContextCacheConfig
from google.adk.apps.app import App
from google.adk.runners import Runner
from google.genai import types as genai_types

from app.agent.callbacks import CallbackState
from app.agent.plugins import TokenCounter, TokenTrackingPlugin
from app.agent.prompts import build_instruction_state
from app.agent.types import ChatRequest, ImageData
from app.agent.workspace_agent import build_agent
from app.firestore.brand_dna import get_workspace_brand_dna
from app.firestore.session_service import FirestoreSessionService
from app.firestore.social_accounts import get_workspace_social_accounts
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.firestore.workspace import get_workspace_settings
from app.storage.firebase_storage import upload_image_to_storage

logger = logging.getLogger(__name__)

# Shared session service — singleton, persists across requests
_session_service: FirestoreSessionService | None = None


def _get_session_service() -> FirestoreSessionService:
    """Return the shared Firestore session service, creating on first use."""
    global _session_service
    if _session_service is None:
        # Ensure Firestore is initialized
        from app.firestore.client import get_db
        get_db()
        _session_service = FirestoreSessionService()
    return _session_service


# Module-level shared httpx client for connection reuse
_http_client: httpx.AsyncClient | None = None


async def _get_http_client() -> httpx.AsyncClient:
    """Return a shared httpx.AsyncClient, creating it on first use."""
    global _http_client
    if _http_client is None:
        _http_client = httpx.AsyncClient(timeout=30.0)
    return _http_client


async def _resolve_reference_image(last_generated_image: dict | None) -> ImageData | None:
    """Resolve a lastGeneratedImage payload to base64 ImageData."""
    if not last_generated_image:
        return None

    if last_generated_image.get("base64"):
        return ImageData(
            base64=last_generated_image["base64"],
            mimeType=last_generated_image.get("mimeType", "image/png"),
        )

    if last_generated_image.get("url"):
        try:
            client = await _get_http_client()
            resp = await client.get(last_generated_image["url"])
            resp.raise_for_status()
            b64 = base64.b64encode(resp.content).decode("utf-8")
            return ImageData(
                base64=b64,
                mimeType=resp.headers.get("content-type", last_generated_image.get("mimeType", "image/png")),
            )
        except Exception as e:
            logger.error("[Agent] Failed to fetch last generated image: %s", e)

    return None


async def _resolve_attachments(attachments: list | None) -> list[dict]:
    """Resolve attachment URLs to base64 inline data parts."""
    if not attachments:
        return []

    client = await _get_http_client()
    parts = []
    for att in attachments:
        b64 = att.base64 or ""
        mime = att.mimeType or "image/png"

        if not b64 and att.url:
            try:
                resp = await client.get(att.url)
                resp.raise_for_status()
                b64 = base64.b64encode(resp.content).decode("utf-8")
                mime = resp.headers.get("content-type", mime)
            except Exception as e:
                logger.error("[Agent] Failed to fetch attachment URL %s: %s", att.url, e)
                continue

        if b64:
            parts.append({"inline_data": {"data": b64, "mime_type": mime}})
            parts.append({"text": f"[Attached file: {att.name}]"})

    return parts


def _sse_line(data: dict) -> str:
    return f"data: {json.dumps(data)}\n\n"


async def _prefetch_workspace_context(workspace_id: str) -> str:
    """Pre-fetch brand DNA, voice profiles, social accounts, and settings in parallel.

    Returns a formatted context string to inject into the instruction so the
    agent already knows the workspace data and doesn't re-fetch on every turn.
    This saves 3-4 tool calls (and LLM round trips) per conversation turn.
    """
    # Ensure Firestore client is initialized before parallel calls (not thread-safe)
    from app.firestore.client import get_db
    get_db()

    brand_dna, voice_profiles, social_accounts, settings = await asyncio.gather(
        asyncio.to_thread(get_workspace_brand_dna, workspace_id),
        asyncio.to_thread(get_workspace_voice_profiles, workspace_id),
        asyncio.to_thread(get_workspace_social_accounts, workspace_id),
        asyncio.to_thread(get_workspace_settings, workspace_id),
    )

    sections: list[str] = []

    if brand_dna:
        sections.append(f"BRAND DNA:\n{json.dumps(brand_dna, indent=2, default=str)}")

    if voice_profiles:
        sections.append(f"VOICE PROFILES:\n{json.dumps(voice_profiles, indent=2, default=str)}")

    if social_accounts:
        sections.append(f"SOCIAL ACCOUNTS:\n{json.dumps(social_accounts, indent=2, default=str)}")

    if settings and not settings.get("error"):
        sections.append(f"WORKSPACE SETTINGS:\n{json.dumps(settings, indent=2, default=str)}")

    if not sections:
        return ""

    return "\n\n".join(sections)


APP_NAME = "workspace_agent"


async def stream_agent_chat(req: ChatRequest) -> AsyncGenerator[str, None]:
    """Run the agent and yield SSE lines matching the frontend format."""
    try:
        # Resolve reference image and pre-fetch workspace context in parallel
        reference_image, workspace_context = await asyncio.gather(
            _resolve_reference_image(req.lastGeneratedImage),
            _prefetch_workspace_context(req.workspaceId),
        )

        # Build agent tree (structural config only)
        agent, callback_state, token_counter = build_agent(
            data_store_id=req.dataStoreId,
            reference_image=reference_image,
        )

        # Build dynamic instruction state (resolved from session.state at render time)
        instruction_state = build_instruction_state(
            language=req.language,
            has_brand_knowledge=bool(req.dataStoreId),
            current_editor_content=req.currentEditorContent,
            active_platform_name=req.activePlatformName,
        )

        # Inject pre-fetched workspace context so the agent doesn't re-fetch every turn
        instruction_state["workspace_context"] = (
            f"\n\nPRE-LOADED WORKSPACE DATA (already fetched — do NOT call getBrandDNA, getVoiceProfiles, getSocialAccounts, or getWorkspaceSettings unless you need to verify something has changed after a mutation):\n{workspace_context}"
            if workspace_context
            else ""
        )

        # Create App with token tracking plugin and context caching
        app = App(
            name=APP_NAME,
            root_agent=agent,
            plugins=[TokenTrackingPlugin(counter=token_counter)],
            context_cache_config=ContextCacheConfig(
                min_tokens=2048,
                ttl_seconds=1800,
            ),
        )

        # Get shared Firestore session service
        session_service = _get_session_service()

        runner = Runner(
            app=app,
            session_service=session_service,
        )

        # Session management: resume existing session or create new one
        session = None
        session_id = req.sessionId

        if session_id:
            session = await session_service.get_session(
                app_name=APP_NAME,
                user_id=req.userId,
                session_id=session_id,
            )
            if session:
                # Update instruction state on the resumed session
                # (editor content, language, etc. may have changed)
                session.state.update(instruction_state)
                logger.info(
                    "[Session] Resumed session %s with %d events",
                    session_id, len(session.events),
                )

        if not session:
            # Create new session
            session = await session_service.create_session(
                app_name=APP_NAME,
                user_id=req.userId,
                session_id=session_id,  # Use frontend's ID if provided
                state={
                    "workspace_id": req.workspaceId,
                    "user_id": req.userId,
                    **instruction_state,
                },
            )
            session_id = session.id
            logger.info("[Session] Created new session %s", session_id)

        # Build the new user message
        # When session has events, the ADK includes them as conversation history
        # automatically — no need to prepend history text.
        last_message = req.messages[-1] if req.messages else {"role": "user", "content": "Hello"}
        new_text = last_message.get("content", "")

        # Fallback: if session has no events (new session or events lost),
        # include conversation history in the message for continuity
        if not session.events and len(req.messages) > 1:
            prior_messages = req.messages[:-1][-20:]  # Last 20 prior messages
            history_lines = []
            for m in prior_messages:
                role_label = "User" if m.get("role") == "user" else "Assistant"
                content = m.get("content", "")
                if len(content) > 500:
                    content = content[:500] + "..."
                history_lines.append(f"{role_label}: {content}")
            history_text = "\n\n".join(history_lines)
            new_text = f"CONVERSATION HISTORY:\n{history_text}\n\nCURRENT MESSAGE:\n{new_text}"

        message_parts: list[genai_types.Part] = [genai_types.Part(text=new_text)]

        # Add attachments to the new message
        attachment_parts = await _resolve_attachments(req.attachments)
        for ap in attachment_parts:
            if "inline_data" in ap:
                message_parts.append(
                    genai_types.Part(
                        inline_data=genai_types.Blob(
                            data=ap["inline_data"]["data"],
                            mime_type=ap["inline_data"]["mime_type"],
                        )
                    )
                )
            elif "text" in ap:
                message_parts.append(genai_types.Part(text=ap["text"]))

        # Run the agent
        emitted_text_length = 0
        tool_call_count = 0
        text_was_emitted = False

        async for event in runner.run_async(
            user_id=req.userId,
            session_id=session.id,
            new_message=genai_types.Content(role="user", parts=message_parts),
        ):
            # Flush pending draft previews
            while callback_state.pending_drafts:
                draft = callback_state.pending_drafts.pop(0)
                yield _sse_line({"draftPreview": True, "draft": draft.model_dump()})

            # Check for function calls
            has_function_calls = False
            if event.content and event.content.parts:
                for part in event.content.parts:
                    fc = getattr(part, "function_call", None)
                    if fc:
                        has_function_calls = True
                        tool_name = fc.name or ""
                        logger.info("[Agent] Tool call: %s, author: %s", tool_name, event.author)
                        yield _sse_line({"toolCall": True, "toolName": tool_name})
                        tool_call_count += 1

            if has_function_calls:
                continue

            # Check event content for inline image data (fallback)
            if not callback_state.pending_images and event.content and event.content.parts:
                for part in event.content.parts:
                    inline_data = getattr(part, "inline_data", None)
                    if inline_data and inline_data.data:
                        mime_type = inline_data.mime_type or "image/png"
                        if mime_type.startswith("image/"):
                            data = inline_data.data
                            if isinstance(data, bytes):
                                data = base64.b64encode(data).decode("utf-8")
                            from app.agent.types import ImagePreview

                            callback_state.pending_images.append(
                                ImagePreview(base64Data=data, mimeType=mime_type)
                            )

            # Flush pending image previews (upload to Firebase Storage first)
            while callback_state.pending_images:
                image = callback_state.pending_images.pop(0)
                try:
                    url = upload_image_to_storage(
                        req.workspaceId,
                        image.base64Data,
                        image.mimeType,
                    )
                    yield _sse_line({
                        "imagePreview": True,
                        "image": {"url": url, "mimeType": image.mimeType},
                    })
                except Exception as e:
                    logger.error("[SSE] Failed to upload image: %s", e)
                    yield _sse_line({"error": "Failed to process generated image. Please try again."})

            # Extract text from event
            text = ""
            if event.content and event.content.parts:
                text_parts = []
                for part in event.content.parts:
                    if hasattr(part, "text") and part.text:
                        text_parts.append(part.text)
                text = "".join(text_parts)

            is_final = event.is_final_response() if hasattr(event, "is_final_response") else False

            if text and event.author == "workspace_assistant":
                text_was_emitted = True
                if is_final:
                    if len(text) > emitted_text_length:
                        yield _sse_line({"text": text})
                        emitted_text_length = 0
                    emitted_text_length = 0
                else:
                    emitted_text_length += len(text)
                    yield _sse_line({"text": text})

        # Fallback: if tools were called but no text was emitted
        if tool_call_count > 0 and not text_was_emitted:
            logger.warning("[Agent] No text after %d tool calls. Checking plan execution fallback.", tool_call_count)

            # Try structured planData first (frontend sends plan as separate field)
            plan_items = req.planData

            # Fall back to extracting JSON from the last user message
            if not plan_items:
                plan_items = _extract_plan_from_message(req.messages)

            # Fall back to the last created plan from this session
            if not plan_items and callback_state.last_created_plan:
                plan_items = callback_state.last_created_plan

            if plan_items:
                try:
                    logger.info("[Agent] Fallback: executing content plan for %d items", len(plan_items))
                    yield _sse_line({"toolCall": True, "toolName": "executeContentPlan"})

                    from app.agent._plan_executor import execute_plan_fallback

                    result = await execute_plan_fallback(req.workspaceId, req.userId, plan_items)

                    if result["created"] > 0:
                        summary_lines = [
                            f"- **{p['topic']}** ({p['date']}"
                            + (f" — {', '.join(p['platforms'])}" if p.get("platforms") else "")
                            + ")"
                            for p in result["createdPosts"]
                        ]
                        summary = "\n".join(summary_lines)
                        n = result["created"]
                        yield _sse_line({
                            "text": f"I've created {n} draft post{'s' if n > 1 else ''} from your content plan:\n\n{summary}\n\nYou can find them in your posts section, ready for review and scheduling."
                        })
                    else:
                        yield _sse_line({
                            "text": f"I encountered issues creating the posts. {' '.join(result.get('errors', []))} Please try again."
                        })
                except Exception as e:
                    logger.error("[Agent] Failed to execute plan fallback: %s", e)
                    yield _sse_line({"text": "I had trouble processing your content plan. Please try approving it again."})
            else:
                yield _sse_line({"text": "Done! I've processed your request. You can check your posts section for any new drafts."})

        # Final flush
        while callback_state.pending_drafts:
            draft = callback_state.pending_drafts.pop(0)
            yield _sse_line({"draftPreview": True, "draft": draft.model_dump()})

        while callback_state.pending_plans:
            plan = callback_state.pending_plans.pop(0)
            yield _sse_line({"planPreview": True, "plan": plan.model_dump()})

        while callback_state.pending_images:
            image = callback_state.pending_images.pop(0)
            try:
                url = upload_image_to_storage(req.workspaceId, image.base64Data, image.mimeType)
                yield _sse_line({"imagePreview": True, "image": {"url": url, "mimeType": image.mimeType}})
            except Exception as e:
                logger.error("[SSE] Failed to upload image: %s", e)

        # Done event — includes sessionId for the frontend to track
        yield _sse_line({
            "done": True,
            "sessionId": session_id,
            "tokens": {
                "input": token_counter.prompt_tokens,
                "output": token_counter.output_tokens,
            },
            "credits": 0,  # Credits calculated by the Next.js proxy
        })

    except Exception as e:
        logger.exception("Agent execution failed")

        # Map known errors to user-friendly messages
        error_str = str(e).lower()
        if "resource_exhausted" in error_str or "429" in error_str or "quota" in error_str:
            yield _sse_line({"text": "The AI service is temporarily busy due to high demand. Please try again in a moment."})
        elif "permission" in error_str or "403" in error_str:
            yield _sse_line({"error": "Permission error. Please check your service configuration."})
        else:
            yield _sse_line({"error": "Something went wrong. Please try again."})


def _extract_plan_from_message(messages: list[dict]) -> list[dict] | None:
    """Try to extract a plan JSON array from the last user message."""
    if not messages:
        return None

    last_content = messages[-1].get("content", "")
    if not last_content or "[" not in last_content:
        return None

    start = last_content.find("[")
    if start == -1:
        return None

    depth = 0
    for i in range(start, len(last_content)):
        if last_content[i] == "[":
            depth += 1
        elif last_content[i] == "]":
            depth -= 1
            if depth == 0:
                try:
                    parsed = json.loads(last_content[start : i + 1])
                    if (
                        isinstance(parsed, list)
                        and parsed
                        and isinstance(parsed[0], dict)
                        and "topic" in parsed[0]
                    ):
                        return parsed
                except json.JSONDecodeError:
                    pass
                break

    return None
