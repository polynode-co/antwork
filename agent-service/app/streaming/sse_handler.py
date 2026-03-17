"""SSE event loop: ADK events -> SSE JSON matching the frontend format."""

from __future__ import annotations

import json
import logging
from typing import AsyncGenerator

from google.adk.events import Event
from google.adk.runners import Runner
from google.adk.sessions import InMemorySessionService
from google.genai import types as genai_types

from app.agent.callbacks import CallbackState
from app.agent.types import ChatRequest, ImageData
from app.agent.workspace_agent import build_agent
from app.firestore.posts import create_draft_post
from app.firestore.brand_dna import get_workspace_brand_dna
from app.firestore.voice_profiles import get_workspace_voice_profiles
from app.storage.firebase_storage import upload_image_to_storage

logger = logging.getLogger(__name__)

MAX_MESSAGES = 20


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
        import httpx

        try:
            async with httpx.AsyncClient() as client:
                resp = await client.get(last_generated_image["url"])
                resp.raise_for_status()
                import base64

                b64 = base64.b64encode(resp.content).decode("utf-8")
                return ImageData(
                    base64=b64,
                    mimeType=resp.headers.get("content-type", last_generated_image.get("mimeType", "image/png")),
                )
        except Exception as e:
            logger.error("[Agent] Failed to fetch last generated image: %s", e)

    return None


async def _resolve_attachments(
    attachments: list | None,
) -> list[dict]:
    """Resolve attachment URLs to base64 inline data parts."""
    if not attachments:
        return []

    parts = []
    for att in attachments:
        b64 = att.base64 or ""
        mime = att.mimeType or "image/png"

        if not b64 and att.url:
            import httpx
            import base64

            try:
                async with httpx.AsyncClient() as client:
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


async def stream_agent_chat(req: ChatRequest) -> AsyncGenerator[str, None]:
    """Run the agent and yield SSE lines matching the frontend format."""
    try:
        # Resolve reference image
        reference_image = await _resolve_reference_image(req.lastGeneratedImage)

        # Build agent tree
        agent, callback_state = build_agent(
            language=req.language,
            data_store_id=req.dataStoreId,
            current_editor_content=req.currentEditorContent,
            active_platform_name=req.activePlatformName,
            reference_image=reference_image,
        )

        # Create runner and session
        app_name = "workspace_agent"
        session_service = InMemorySessionService()
        runner = Runner(
            agent=agent,
            app_name=app_name,
            session_service=session_service,
        )

        session = await session_service.create_session(
            app_name=app_name,
            user_id="system",
            state={
                "workspace_id": req.workspaceId,
                "user_id": req.userId,
            },
        )

        # Build conversation context (sliding window)
        recent = req.messages[-MAX_MESSAGES:] if len(req.messages) > MAX_MESSAGES else req.messages
        conversation_text = "\n\n".join(
            f"{'User' if m.get('role') == 'user' else 'Assistant'}: {m.get('content', '')}" for m in recent
        )

        # Build message parts
        message_parts: list[genai_types.Part] = [genai_types.Part.from_text(conversation_text)]

        # Add attachments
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
                message_parts.append(genai_types.Part.from_text(ap["text"]))

        # Run the agent
        emitted_text_length = 0
        tool_call_count = 0
        text_was_emitted = False

        async for event in runner.run_async(
            user_id="system",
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
                                import base64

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

            last_msg = req.messages[-1] if req.messages else {}
            last_content = last_msg.get("content", "")
            import re

            plan_match = re.search(r"execute it with these \d+ posts:\s*(\[[\s\S]*\])", last_content, re.IGNORECASE)

            if plan_match:
                try:
                    plan_items = json.loads(plan_match.group(1))
                    if isinstance(plan_items, list) and plan_items:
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
                except (json.JSONDecodeError, Exception) as e:
                    logger.error("[Agent] Failed to parse plan items: %s", e)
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

        # Done event
        yield _sse_line({
            "done": True,
            "tokens": {
                "input": callback_state.prompt_tokens,
                "output": callback_state.output_tokens,
            },
            "credits": 0,  # Credits calculated by the Next.js proxy
        })

    except Exception as e:
        logger.exception("Agent execution failed")
        yield _sse_line({"error": str(e)})
