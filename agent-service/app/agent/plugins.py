"""Cross-cutting plugins for the agent tree."""

from __future__ import annotations

import logging
from dataclasses import dataclass

from google.adk.models.llm_response import LlmResponse
from google.adk.plugins.base_plugin import BasePlugin
from google.genai import types as genai_types

logger = logging.getLogger(__name__)


@dataclass
class TokenCounter:
    """Accumulates token counts across ALL agents in the tree (root + sub-agents)."""

    prompt_tokens: int = 0
    output_tokens: int = 0


class TokenTrackingPlugin(BasePlugin):
    """Tracks token usage for every LLM call across the entire agent tree.

    Unlike a per-agent after_model_callback, this fires for sub-agent
    calls too (searchWeb, planContent, generateImage, searchBrandKnowledge).
    """

    def __init__(self, counter: TokenCounter) -> None:
        super().__init__(name="token_tracking")
        self.counter = counter

    async def after_model_callback(self, *, callback_context, llm_response):
        if llm_response and llm_response.usage_metadata:
            self.counter.prompt_tokens += llm_response.usage_metadata.prompt_token_count or 0
            self.counter.output_tokens += llm_response.usage_metadata.candidates_token_count or 0
        return None

    async def on_model_error_callback(
        self, *, callback_context, llm_request, error,
    ) -> LlmResponse | None:
        """Intercept model errors and return a user-friendly response.

        This prevents 429 rate limits, quota exhaustion, and other transient
        errors from crashing the entire agent execution. The agent receives a
        text response explaining the issue and can continue the conversation.
        """
        error_str = str(error).lower()

        if "resource_exhausted" in error_str or "429" in error_str or "quota" in error_str:
            logger.warning("[Plugin] Rate limited (429), returning graceful response: %s", error)
            return LlmResponse(
                content=genai_types.Content(
                    role="model",
                    parts=[genai_types.Part(
                        text="I'm temporarily unable to complete this request due to high demand. Please try again in a moment."
                    )],
                )
            )

        if "500" in error_str or "internal" in error_str:
            logger.warning("[Plugin] Server error, returning graceful response: %s", error)
            return LlmResponse(
                content=genai_types.Content(
                    role="model",
                    parts=[genai_types.Part(
                        text="The AI service encountered a temporary issue. Please try again."
                    )],
                )
            )

        # Unknown errors — let them propagate
        return None
