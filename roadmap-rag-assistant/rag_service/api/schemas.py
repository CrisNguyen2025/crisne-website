"""Pydantic request/response schemas for the FastAPI endpoints."""

from __future__ import annotations

from typing import Annotated, Any, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator



def reject_shared_thread(value: str) -> str:
    """"default" (alone or scoped as "visitor:default") is the thread every id-less caller would share."""
    if value.strip().lower().rsplit(":", 1)[-1] in ("", "default"):
        raise ValueError("thread_id must identify one conversation; generate one per chat (e.g. a UUID)")
    return value

class PreviewTargetEdit(BaseModel):
    """Target fields (topic and/or section) the Owner edited on a Preview card."""

    topic: Optional[str] = Field(default=None, max_length=200)
    section: Optional[str] = Field(default=None, max_length=200)


class ChatRequest(BaseModel):
    """POST /chat request body."""

    message: str = Field(max_length=2000, description="Natural language prompt from user")
    # Required: a shared default thread let one caller read another's conversation and confirm their preview
    thread_id: str = Field(min_length=1, max_length=200, description="Conversation thread ID for memory continuity")

    _thread = field_validator("thread_id")(lambda cls, v: reject_shared_thread(v))
    context: Optional[dict] = Field(
        default=None,
        description="Page context from the web client: roadmapSlug, layerId, itemId",
    )
    # Names the Owner edited on a create Preview; applied when this message confirms it (commands.handle_pending)
    titles: Optional[list[Annotated[str, Field(min_length=1, max_length=200)]]] = Field(default=None, max_length=20)
    target: Optional[PreviewTargetEdit] = Field(default=None)
    connectors: Optional[list[Annotated[str, Field(min_length=1, max_length=32)]]] = Field(
        default=None,
        max_length=5,
        description="Active per-turn external context connectors (e.g. ['gmail']), Owner-only.",
    )


class ChatSuggestion(BaseModel):
    """Clickable prompt chip returned alongside a reply."""

    label: str
    prompt: str


class ContextRequest(BaseModel):
    """POST /chat/context request body."""

    thread_id: str = Field(min_length=1, max_length=200)

    _thread = field_validator("thread_id")(lambda cls, v: reject_shared_thread(v))


class ToolCallResult(BaseModel):
    """Represents a single tool call executed by the agent."""

    name: str
    args: dict
    result: str


class ChatResponse(BaseModel):
    """POST /chat response body."""

    message: str = Field(description="Agent's final text response")
    tool_calls: list[ToolCallResult] = Field(
        default_factory=list,
        description="List of tools invoked during this turn",
    )
    suggestions: list[ChatSuggestion] = Field(default_factory=list)


class IndexHealthInfo(BaseModel):
    """Index freshness and state in GET /health."""

    synced: bool
    current: bool
    documents: int
    age_seconds: Optional[float] = None
    last_error: Optional[str] = None
    vectors_pending: int = 0
    vectors_cached: int = 0
    cache_hit_rate: Optional[float] = None
    chunks: int = 0  # lesson sections indexed on their own (full-export `chunks`)
    last_sync_ms: Optional[float] = None  # duration of the last full sync
    version_checks_skipped: int = 0  # TTL refreshes that skipped full-export: index-version unchanged
    sync_count: int = 0
    change_generation: int = 0
    indexed_generation: int = 0
    sync_task_active: bool = False


class HealthResponse(BaseModel):
    """GET /health response body."""

    status: str
    adapter_mode: str
    llm_model: str
    tools_count: int
    index: IndexHealthInfo


class ActionConfirmRequest(BaseModel):
    """POST /chat/confirm and /chat/cancel request body."""

    thread_id: str = Field(min_length=1, max_length=200, description="Conversation thread ID")

    _thread = field_validator("thread_id")(lambda cls, v: reject_shared_thread(v))
    action_id: str | None = Field(default=None, description="Optional action or thread ID alias")
    titles: Optional[list[Annotated[str, Field(min_length=1, max_length=200)]]] = Field(default=None, max_length=20)
    target: Optional[PreviewTargetEdit] = Field(default=None)


class ActionConfirmResponse(BaseModel):
    """Response body for confirm/cancel."""

    success: bool
    message: str
    kind: str | None = None
    # What the confirmed action wrote (see rag_service/execution/changes.py); absent when nothing changed
    changes: dict | None = None



class PlanRequest(BaseModel):
    """POST /chat/plan: choose one WebMCP tool for a message (the browser runs it)."""

    message: str
    tools: list[dict] = Field(default_factory=list, description="WebMCP tools: name, description, inputSchema")
    context: Optional[dict] = None


class PlanResponse(BaseModel):
    tool: Optional[str] = None
    args: dict = Field(default_factory=dict)
    reply: str = ""


class MatchLessonsRequest(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    tldr: str = Field(default="", max_length=1000)
    takeaways: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=20)
    why_it_matters: str = Field(default="", max_length=600)
    caveats: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=10)
    tags: list[Annotated[str, Field(max_length=64)]] = Field(default_factory=list, max_length=15)
    limit: int = Field(default=5, ge=1, le=10)


class MatchedLessonItem(BaseModel):
    lesson_id: str
    lesson_slug: str
    title: str
    topic_slug: str
    topic_title: str
    section: Optional[str] = None
    score: float
    duplicate_warning: bool = False
    version_update_hint: bool = False
    contradiction_warning: bool = False


MatchRecommendedAction = Literal[
    "append_update",
    "append_existing",
    "create_in_section",
    "create_in_topic",
    "new_section",
    "new_topic",
    "archive_reference",
]


class MatchLessonsResponse(BaseModel):
    suggested_topic_slug: Optional[str] = None
    suggested_topic_title: Optional[str] = None
    suggested_section: Optional[str] = None
    matches: list[MatchedLessonItem] = Field(default_factory=list)
    confidence: float = 0.0
    recommended_action: MatchRecommendedAction = "archive_reference"
    match_reason: str = ""
    suggested_lesson_title: Optional[str] = None


class SuggestNewsGroupItemInput(BaseModel):
    news_item_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=300)
    tldr: str = Field(default="", max_length=1000)
    takeaways: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=20)
    why_it_matters: str = Field(default="", max_length=600)
    caveats: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=10)
    tags: list[Annotated[str, Field(max_length=64)]] = Field(default_factory=list, max_length=15)
    candidate_topic_slug: Optional[str] = Field(default=None, max_length=128)


class SuggestNewsGroupsRequest(BaseModel):
    items: list[SuggestNewsGroupItemInput] = Field(min_length=1, max_length=50)


class SuggestedNewGroup(BaseModel):
    kind: Literal["new_section", "new_topic"]
    group_key: str
    group_label: str
    topic_slug: Optional[str] = None
    topic_title: Optional[str] = None
    section: Optional[str] = None


class SuggestNewsGroupsResponse(BaseModel):
    groups_by_item_id: dict[str, SuggestedNewGroup] = Field(default_factory=dict)


class MatchLessonsBatchItemInput(BaseModel):
    news_item_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=300)
    tldr: str = Field(default="", max_length=1000)
    takeaways: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=20)
    why_it_matters: str = Field(default="", max_length=600)
    caveats: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=10)
    tags: list[Annotated[str, Field(max_length=64)]] = Field(default_factory=list, max_length=15)


class MatchLessonsBatchRequest(BaseModel):
    items: list[MatchLessonsBatchItemInput] = Field(min_length=1, max_length=50)
    limit: int = Field(default=5, ge=1, le=10)


class MatchLessonsBatchItemResult(MatchLessonsResponse):
    suggested_new_group: Optional[SuggestedNewGroup] = None


class MatchLessonsBatchResponse(BaseModel):
    results: dict[str, MatchLessonsBatchItemResult] = Field(default_factory=dict)
    failed_ids: list[str] = Field(default_factory=list)


class DraftStatement(BaseModel):
    id: str = Field(pattern=r"^S\d{1,2}$")
    text: str = Field(min_length=1, max_length=600)
    source_title: str = Field(default="", max_length=240)


class DraftNewsLessonRequest(BaseModel):
    mode: Literal["create_lesson", "append_to_lesson"]
    topic: str = Field(min_length=1, max_length=200)
    section: Optional[str] = Field(default=None, max_length=200)
    lesson_title: str = Field(min_length=1, max_length=300)
    lesson_content: str = Field(default="", max_length=100_000)
    statements: list[DraftStatement] = Field(min_length=1, max_length=30)


DraftBlockKind = Literal["paragraph", "bullet_list", "callout", "code"]
DraftCalloutTone = Literal["info", "warning", "success", "error"]

_CALLOUT_TONE_ALIASES: dict[str, DraftCalloutTone] = {
    "info": "info",
    "tip": "info",
    "hint": "info",
    "note": "info",
    "abstract": "info",
    "summary": "info",
    "warning": "warning",
    "warn": "warning",
    "caution": "warning",
    "important": "warning",
    "alert": "warning",
    "attention": "warning",
    "success": "success",
    "check": "success",
    "done": "success",
    "ok": "success",
    "error": "error",
    "danger": "error",
    "critical": "error",
    "bug": "error",
    "fail": "error",
    "failure": "error",
}


class DraftLessonBlock(BaseModel):
    kind: DraftBlockKind = "paragraph"
    subheading: Optional[str] = Field(default=None, max_length=120)
    text: str = Field(default="", max_length=1200)
    items: Optional[list[Annotated[str, Field(min_length=1, max_length=320)]]] = Field(
        default=None,
        max_length=8,
    )
    callout_tone: Optional[DraftCalloutTone] = None
    language: Optional[str] = Field(default=None, max_length=24)
    statement_ids: list[str] = Field(min_length=1)

    @field_validator("callout_tone", mode="before")
    @classmethod
    def _normalize_callout_tone(cls, raw: Any) -> Optional[DraftCalloutTone]:
        if raw is None:
            return None
        cleaned = str(raw).strip().lower()
        if not cleaned:
            return None
        return _CALLOUT_TONE_ALIASES.get(cleaned, "info")

    @model_validator(mode="after")
    def normalize_structured_block(self) -> "DraftLessonBlock":
        cleaned_text = self.text.strip()
        if self.kind == "bullet_list":
            cleaned_items = [it.strip() for it in (self.items or []) if it.strip()]
            if cleaned_items:
                self.items = cleaned_items[:8]
                if not cleaned_text:
                    self.text = "\n".join(f"- {it}" for it in self.items)[:1200]
                else:
                    self.text = cleaned_text
                return self
            lines = [ln.lstrip("-•* ").strip() for ln in cleaned_text.splitlines() if ln.strip()]
            if len(lines) >= 2:
                self.items = lines[:8]
                self.text = cleaned_text
                return self
            self.kind = "paragraph"
            self.items = None

        if not cleaned_text:
            raise ValueError("DraftLessonBlock.text must not be empty")
        self.text = cleaned_text
        if self.kind == "callout" and self.callout_tone is None:
            self.callout_tone = "info"
        return self


class DraftLessonSection(BaseModel):
    placement: Literal["existing_h2", "new_h2"]
    heading: str = Field(min_length=1, max_length=120)
    blocks: list[DraftLessonBlock] = Field(min_length=1, max_length=10)


class DraftSkippedStatement(BaseModel):
    statement_id: str = Field(min_length=1, max_length=16)
    reason: Literal["covered_in_lesson", "merged_duplicate", "noise"]


class DraftNewsLessonResponse(BaseModel):
    sections: list[DraftLessonSection] = Field(default_factory=list, max_length=6)
    skipped: list[DraftSkippedStatement] = Field(default_factory=list)
    trace_id: Optional[str] = None


class AskNewsCodeSnippet(BaseModel):
    label: str = Field(default="", max_length=120)
    snippet: str = Field(default="", max_length=1000)
    language: Optional[str] = Field(default=None, max_length=32)


class AskNewsContextRequest(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    domain: str = Field(default="", max_length=120)
    tldr: str = Field(default="", max_length=1000)
    takeaways: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=20)
    why_it_matters: str = Field(default="", max_length=600)
    caveats: list[Annotated[str, Field(max_length=400)]] = Field(default_factory=list, max_length=10)
    code_or_commands: list[AskNewsCodeSnippet] = Field(default_factory=list, max_length=6)
    personal_note: str = Field(default="", max_length=4000)
    question: str = Field(min_length=2, max_length=600)
    limit: int = Field(default=4, ge=1, le=8)


class AskNewsRelatedLesson(BaseModel):
    lesson_id: str
    lesson_slug: str
    topic_slug: str
    topic_title: str
    title: str
    section: Optional[str] = None


class AskNewsContextResponse(BaseModel):
    answer: str
    related_lessons: list[AskNewsRelatedLesson] = Field(default_factory=list)
    trace_id: Optional[str] = None


class McpPassageItem(BaseModel):
    heading: Optional[str] = None
    anchor: Optional[str] = None
    text: str


class McpRetrievedItem(BaseModel):
    doc_type: Literal["topic", "item"] = "item"
    lesson_id: str
    lesson_slug: Optional[str] = None
    topic_slug: str
    topic_title: str
    section: Optional[str] = None
    title: str
    href: str
    score: float
    passages: list[McpPassageItem] = Field(default_factory=list)


class McpRetrieveRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    topic_slug: Optional[str] = Field(default=None, max_length=128)
    limit: int = Field(default=6, ge=1, le=15)


class McpRetrieveResponse(BaseModel):
    index_ready: bool
    items: list[McpRetrievedItem] = Field(default_factory=list)


class McpActionLessonItem(BaseModel):
    lesson_id: str
    lesson_slug: str
    topic_slug: str
    topic_title: str
    section: Optional[str] = None
    title: str
    status: str
    next_review_at: Optional[str] = None
    review_interval_days: Optional[float] = None
    status_updated_at: Optional[str] = None


class McpContradictionItem(BaseModel):
    lesson_id: str
    lesson_slug: str
    title: str
    roadmap_slug: str
    roadmap_title: str
    related_lesson_id: str
    related_lesson_slug: str
    related_title: str
    status: str = "pending_review"
    note: Optional[str] = None


class McpRadarSummary(BaseModel):
    source_summary: str
    known_tech: list[str] = Field(default_factory=list)
    in_progress_tech: list[str] = Field(default_factory=list)
    missing_gaps: list[str] = Field(default_factory=list)
    version_drift: list[str] = Field(default_factory=list)


McpActionQueueScope = Literal["all", "digest", "radar", "contradicts"]


class McpActionQueueRequest(BaseModel):
    scope: McpActionQueueScope = "all"
    topic_slug: Optional[str] = Field(default=None, max_length=128)
    limit: int = Field(default=15, ge=1, le=30)


class McpQuizGapItem(BaseModel):
    id: str
    topic_slug: Optional[str] = None
    lesson_id: Optional[str] = None
    summary: str
    created_at: Optional[str] = None


class McpActionQueueResponse(BaseModel):
    scope: McpActionQueueScope
    due_reviews: list[McpActionLessonItem] = Field(default_factory=list)
    stale_learning: list[McpActionLessonItem] = Field(default_factory=list)
    next_targets: list[McpActionLessonItem] = Field(default_factory=list)
    contradicts: list[McpContradictionItem] = Field(default_factory=list)
    quiz_gaps: list[McpQuizGapItem] = Field(default_factory=list)
    radar: Optional[McpRadarSummary] = None
    pending_news_count: int = 0



