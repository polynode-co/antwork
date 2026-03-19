"""Agent factory: builds the workspace assistant agent tree per request."""

from __future__ import annotations

import logging
import pathlib

from google.adk.agents import Agent
from google.adk.agents.callback_context import CallbackContext
from google.adk.skills import load_skill_from_dir
from google.adk.tools import AgentTool, VertexAiSearchTool, google_search
from google.adk.tools.load_web_page import load_web_page
from google.adk.tools.skill_toolset import SkillToolset
from google.genai import types as genai_types

from app.config import GOOGLE_CLOUD_LOCATION, GOOGLE_CLOUD_PROJECT

from .callbacks import (
    CallbackState,
    make_image_after_model_callback,
    make_image_before_model_callback,
    make_main_before_tool_callback,
    make_planner_before_tool_callback,
)
from .plugins import TokenCounter
from .prompts import (
    BRAND_KNOWLEDGE_INSTRUCTION,
    IMAGE_GEN_INSTRUCTION_NO_REF,
    IMAGE_GEN_INSTRUCTION_WITH_REF,
    MAIN_INSTRUCTION,
    SEARCH_WEB_INSTRUCTION,
    build_planner_instruction,
)
from .tools import (
    create_content_plan_tool,
    create_draft_post_tool,
    delete_post_tool,
    execute_content_plan_tool,
    get_brand_dna,
    get_post_stats,
    get_posts,
    get_social_accounts,
    get_voice_profiles,
    get_workspace_settings_tool,
    update_post_tool,
)
from .types import ImageData

logger = logging.getLogger(__name__)

FLASH_MODEL = "gemini-3-flash-preview"
IMAGE_MODEL = "gemini-3.1-flash-image-preview"

# Skills directory (co-located with this module)
_SKILLS_DIR = pathlib.Path(__file__).parent / "skills"

# Skill directory names to load
_SKILL_NAMES = [
    "post-creation",
    "post-refinement",
    "content-planning",
    "image-generation",
    "analytics-insights",
    "post-management",
    "research",
]


def _load_skills() -> list:
    """Load all skill definitions from the skills directory."""
    skills = []
    for name in _SKILL_NAMES:
        skill_path = _SKILLS_DIR / name
        try:
            skills.append(load_skill_from_dir(skill_path))
        except (FileNotFoundError, ValueError) as e:
            logger.warning("Failed to load skill '%s': %s", name, e)
    return skills


# ---------------------------------------------------------------------------
# State initialization callback
# ---------------------------------------------------------------------------

async def _initialize_state(callback_context: CallbackContext) -> None:
    """Ensure all required state keys exist with safe defaults.

    Prevents KeyError crashes if state is incomplete (e.g. during evals
    or when a placeholder is missing from the session).
    """
    state = callback_context.state
    state.setdefault("workspace_id", "")
    state.setdefault("user_id", "")
    # Instruction template placeholders
    state.setdefault("lang_instruction", "Respond in the same language the user writes in.")
    state.setdefault("editor_context", "")
    state.setdefault("workspace_context", "")
    state.setdefault("today_date", "")


# ---------------------------------------------------------------------------
# Agent factory
# ---------------------------------------------------------------------------

def build_agent(
    *,
    data_store_id: str | None = None,
    reference_image: ImageData | None = None,
) -> tuple[Agent, CallbackState, TokenCounter]:
    """Build the full agent tree for a single chat request.

    Returns the root agent, the shared CallbackState for capturing
    previews during execution, and a TokenCounter for billing.
    """
    callback_state = CallbackState(reference_image=reference_image)
    token_counter = TokenCounter()

    # --- Sub-agents ---

    # Web search sub-agent
    web_search_agent = Agent(
        name="searchWeb",
        description=(
            "Searches the web for current information, trends, statistics, competitor analysis, "
            "and industry news. Use when the user asks about current events, market trends, or needs external data."
        ),
        model=FLASH_MODEL,
        tools=[google_search, load_web_page],
        instruction=SEARCH_WEB_INSTRUCTION,
        disallow_transfer_to_parent=True,
        disallow_transfer_to_peers=True,
    )

    # Content planner sub-agent
    planner_agent = Agent(
        name="planContent",
        description=(
            "Creates a strategic multi-day content plan for social media. Use when the user asks "
            "to plan content for multiple days, create a content calendar, plan a week/month of posts, "
            "or build a posting schedule. Returns an interactive plan preview that the user can review, "
            "modify, and approve."
        ),
        model=FLASH_MODEL,
        tools=[
            get_brand_dna,
            get_workspace_settings_tool,
            get_social_accounts,
            get_posts,
            get_voice_profiles,
            create_content_plan_tool,
        ],
        instruction=build_planner_instruction(),
        before_tool_callback=make_planner_before_tool_callback(callback_state),
        disallow_transfer_to_parent=True,
        disallow_transfer_to_peers=True,
    )

    # Image generation sub-agent
    image_agent = Agent(
        name="generateImage",
        description=(
            "Generates images for social media posts. Use when the user asks to create, generate, "
            "or design an image, graphic, visual, or illustration for their posts or brand."
        ),
        model=IMAGE_MODEL,
        instruction=(IMAGE_GEN_INSTRUCTION_WITH_REF if reference_image else IMAGE_GEN_INSTRUCTION_NO_REF),
        generate_content_config=genai_types.GenerateContentConfig(
            response_modalities=["TEXT", "IMAGE"],
        ),
        before_model_callback=make_image_before_model_callback(callback_state),
        after_model_callback=make_image_after_model_callback(callback_state),
        disallow_transfer_to_parent=True,
        disallow_transfer_to_peers=True,
    )

    # Main agent tools — always available (data + write tools)
    tools: list = [
        get_brand_dna,
        get_posts,
        get_social_accounts,
        get_post_stats,
        get_workspace_settings_tool,
        create_draft_post_tool,
        update_post_tool,
        delete_post_tool,
        execute_content_plan_tool,
        get_voice_profiles,
        AgentTool(agent=planner_agent),
        AgentTool(agent=web_search_agent),
        AgentTool(agent=image_agent),
    ]

    # Conditionally add brand knowledge search
    if data_store_id:
        datastore_path = (
            f"projects/{GOOGLE_CLOUD_PROJECT}/locations/{GOOGLE_CLOUD_LOCATION}"
            f"/collections/default_collection/dataStores/{data_store_id}"
        )
        brand_knowledge_agent = Agent(
            name="searchBrandKnowledge",
            description=(
                "Searches the brand website content for specific product details, services, pricing, "
                "features, and brand messaging. Use when the user asks about their website content "
                "or needs brand-specific facts."
            ),
            model=FLASH_MODEL,
            tools=[VertexAiSearchTool(data_store_id=datastore_path)],
            instruction=BRAND_KNOWLEDGE_INSTRUCTION,
            disallow_transfer_to_parent=True,
            disallow_transfer_to_peers=True,
        )
        tools.append(AgentTool(agent=brand_knowledge_agent))

    # --- Skills: progressive disclosure of domain-specific instructions ---
    skills = _load_skills()
    if skills:
        skill_toolset = SkillToolset(skills=skills)
        tools.append(skill_toolset)

    # --- Main agent (uses slim MAIN_INSTRUCTION + skills for detailed guidance) ---
    root_agent = Agent(
        name="workspace_assistant",
        model=FLASH_MODEL,
        instruction=MAIN_INSTRUCTION,
        tools=tools,
        before_agent_callback=_initialize_state,
        before_tool_callback=make_main_before_tool_callback(callback_state),
    )

    return root_agent, callback_state, token_counter
