"""Pydantic models for agent previews and request/response types."""

from __future__ import annotations

from pydantic import BaseModel, Field


class DraftVersion(BaseModel):
    label: str = ""  # e.g. "Concise", "Storytelling", "Bold"
    text: str


class DraftPreview(BaseModel):
    text: str  # Primary version text
    platforms: list[str] = Field(default_factory=list)
    hashtags: list[str] = Field(default_factory=list)
    goal: str | None = None
    action: str = "draft"  # "draft" | "schedule" | "publish_now"
    scheduledFor: str | None = None
    versions: list[DraftVersion] = Field(default_factory=list)  # Alternative versions


class ImagePreview(BaseModel):
    base64Data: str
    mimeType: str = "image/png"


class ContentPlanPost(BaseModel):
    date: str = ""
    time: str = ""
    topic: str = ""
    postFocus: str = ""
    goal: str = ""
    voice: str = ""
    platforms: list[str] = Field(default_factory=list)


class ContentPlan(BaseModel):
    days: int = 7
    startDate: str = ""
    theme: str | None = None
    platforms: list[str] = Field(default_factory=list)
    plan: list[ContentPlanPost] = Field(default_factory=list)


class ImageData(BaseModel):
    base64: str
    mimeType: str


class Attachment(BaseModel):
    base64: str | None = None
    url: str | None = None
    mimeType: str = "image/png"
    name: str = ""


class ChatRequest(BaseModel):
    workspaceId: str
    userId: str
    messages: list[dict]
    language: str = "en"
    dataStoreId: str | None = None
    currentEditorContent: str | None = None
    activePlatformName: str | None = None
    attachments: list[Attachment] | None = None
    lastGeneratedImage: dict | None = None
    planData: list[dict] | None = None  # Structured plan for execution (avoids regex parsing)
    sessionId: str | None = None  # ADK session ID for multi-turn persistence
