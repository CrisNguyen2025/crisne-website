/**
 * TypeScript types for the Roadmap RAG Assistant SDK.
 * Mirrors the Python Pydantic schemas from rag_service/api/schemas.py.
 */

export interface ToolCallResult {
  name: string;
  args: Record<string, unknown>;
  result: string;
  status?: 'running' | 'success' | 'failed';
  error?: string;
  startedAt?: number;
  endedAt?: number;
}

export type ConnectorId = 'gmail';

export type ConnectorStatusValue = 'disconnected' | 'connected' | 'expired' | 'error';

export interface GmailConnectorConfig {
  allowedLabelIds?: string[];
  defaultQuery?: string;
  maxEmails?: number;
  excludeSensitiveSubjects?: boolean;
}

export interface GmailLabelOption {
  id: string;
  name: string;
}

export interface GmailConnectorStatus {
  connected: boolean;
  status: ConnectorStatusValue;
  accountEmail: string | null;
  config: GmailConnectorConfig;
  labels?: GmailLabelOption[];
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

export interface ChatSuggestion {
  label: string;
  prompt: string;
}

export interface MessageContextMeta {
  connectors?: ConnectorId[];
  slashCommand?: string;
  gmailRefs?: { subject: string; from: string; date?: string }[];
  pageContext?: {
    roadmapSlug?: string;
    roadmapTitle?: string;
    section?: string;
    itemTitle?: string;
    url?: string;
  };
}

export interface ChatRequest {
  message: string;
  thread_id?: string;
  context?: PageContext;
  connectors?: ConnectorId[];
}

/** Page the user is viewing; lets the assistant resolve "này" / "đây" references and surface active page context. */
export interface PageContext {
  roadmapSlug?: string;
  roadmapTitle?: string;
  /** The section (mục) open in the list, by name (ADR-0009) */
  section?: string;
  itemId?: string;
  itemTitle?: string;
}

export interface ChatResponse {
  message: string;
  thinking?: string;
  tool_calls: ToolCallResult[];
  /** Final state of every step of the turn (streaming endpoint only). */
  steps?: AssistantStepEvent[];
  /** Documents the answer used (streaming endpoint only). */
  sources?: ChatSource[];
  /** Claims in `message` and the sources behind each (streaming endpoint only). */
  citations?: ChatCitation[];
  /** What the turn's actions wrote, one per executed action (streaming endpoint only). */
  changes?: ChangeReview[];
  /** Clickable follow-up / quiz prompt chips returned by the turn. */
  suggestions?: ChatSuggestion[];
  /** Context attachments metadata associated with a message turn. */
  contextMeta?: MessageContextMeta;
  /** Langfuse trace of the turn, to attach 👍/👎 feedback to (streaming endpoint, only when tracing is on). */
  traceId?: string;
}

/** A row an action created, updated, or deleted. */
export interface ChangeEntry {
  op: 'create' | 'update' | 'delete';
  level: 'topic' | 'layer' | 'group' | 'item' | 'section' | 'content' | 'memory' | (string & {});
  title: string;
  id?: string;
  code?: string;
  /** Rows a delete removed with this one (a delete cascades), parents first. */
  children?: { level: string; title: string }[];
}

/**
 * What one executed action actually changed, streamed as SSE `event: change_review`
 * (contract: rag_service/execution/changes.py). Sent only when something was written.
 */
export interface ChangeReview {
  id: string;
  action: 'create' | 'update' | 'delete' | (string & {});
  level: string;
  /** Where the entries were created (topic slug). */
  parent?: string;
  /** Rows written / deleted, children included. */
  added: number;
  updated?: number;
  removed: number;
  entries: ChangeEntry[];
  /** Titles left alone because they already exist. */
  skipped?: string[];
  /** True when children were cut short by the server. */
  truncated?: boolean;
}

export type ActionPreviewKind =
  | 'cud'
  | 'concept_promotion'
  | 'content_draft'
  | 'lesson_edit'
  | 'section_rename'
  | 'status_change'
  | 'memory_change'
  | (string & {});

export interface EditablePreviewTarget {
  topic?: string;
  section?: string;
}

export interface ActionPreviewMeta {
  actionId?: string;
  kind?: ActionPreviewKind;
  confirmable: boolean;
  editableTitles?: string[];
  editableTarget?: EditablePreviewTarget;
}

/** A document the answer used; `cited` when a claim cites it or the answer links it inline. */
export interface ChatSource {
  id: string;
  title: string;
  href?: string | null;
  cited: boolean;
}

/**
 * A claim in the answer and the sources behind it. `start`/`end` are UTF-16 indexes into the
 * final message (`message.slice(start, end) === text`); `text` locates the claim if they drift.
 */
export interface ChatCitation {
  start: number;
  end: number;
  text: string;
  source_ids: string[];
}

/** A document found by the retrieval step. */
export interface AssistantStepItem {
  title: string;
  type?: 'topic' | 'layer' | 'item' | string;
  topic?: string;
  href?: string;
  /** Owner only. Orders the items; its scale depends on the retrieval path, so never show it as %. */
  score?: number;
}

/** One kind of input in the conversation's context (POST /chat/context, rag_service/context_usage.py). */
export interface ContextPart {
  key: 'system' | 'owner_memory' | 'messages' | 'retrieved' | 'message' | 'output' | (string & {});
  label: string;
  /** Estimated from the prompt text (characters / 4). */
  tokens: number;
  /** messages/owner_memory: how many are in the window; retrieved: most documents per answer. */
  count?: number;
  /** messages/owner_memory: most the window holds before capping. */
  limit?: number;
  /** owner_memory: split between user-declared explicit facts and Abot observations. */
  breakdown?: {
    explicit: { count: number; tokens: number };
    observation: { count: number; tokens: number };
  };
}

/** An input that exists but is kept out of the prompt (shown without a share, like deferred tools). */
export interface ContextOmitted {
  key: 'history_outside' | 'retrieved_dropped' | (string & {});
  label: string;
  count: number;
}

/** What the last answer of the conversation actually sent. */
export interface ContextLastTurn {
  /** Measured by the provider when `measured`, else estimated. */
  input_tokens: number;
  output_tokens: number;
  measured: boolean;
  retrieved_tokens: number;
  documents: { label: string; tokens: number }[];
  dropped_documents: number;
}

/**
 * The conversation's context the way Claude Code's Context panel shows it: what the next answer carries
 * for sure (`parts`), slots kept for each answer (`reserved`), against Abot's own budget. Numbers and
 * labels only, never prompt text.
 */
export interface ConversationContext {
  model: string;
  /** The model's context window, a reference only: Abot's caps keep prompts far below it. */
  window: number;
  /** Sum of Abot's caps: system prompt, full history window and the reserved slots. */
  budget: number;
  /** Tokens in context now: the parts. */
  used: number;
  parts: ContextPart[];
  reserved: ContextPart[];
  omitted: ContextOmitted[];
  last_turn: ContextLastTurn | null;
}

export type AssistantStepKind = 'routing' | 'retrieval' | 'tool' | 'generation' | 'guard';

/**
 * One step of a chat turn, streamed as SSE `event: step` (contract: rag_service/steps.py).
 * Events with the same `id` update the step: `running`, then `done` or `error`.
 * The server sends data only; labels are mapped on the client (see `formatStepLabel`).
 */
export interface AssistantStepEvent {
  id: string;
  kind: AssistantStepKind | (string & {});
  status: 'running' | 'done' | 'error';
  /** Server-measured, on done/error when a running event came first. */
  duration_ms?: number;
  detail?: string;
  // routing
  intent?: string;
  confidence?: number;
  method?: string;
  // retrieval
  count?: number;
  items?: AssistantStepItem[];
  /** Searches run for the question (more than 1 when it was rewritten from history). */
  queries?: number;
  rewritten?: boolean;
  /** Results before the on-topic check, sent only when the check dropped some. */
  before_gate?: number;
  // tool
  name?: string;
  /** Owner only. */
  args?: Record<string, unknown>;
  result?: string;
  // generation
  mode?: 'llm' | 'context' | 'no_match' | 'template' | (string & {});
  fallback_reason?: string;
  // guard (owner only)
  grounding?: 'ok' | 'issues';
  ungrounded_terms?: string[];
  future_promise?: string[];
  invalid_links?: string[];
  /** Client clock (epoch ms), set by the chat hook; not sent by the server. */
  startedAt?: number;
  endedAt?: number;
}

export interface WebMcpToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface PlanResponse {
  tool: string | null;
  args: Record<string, unknown>;
  reply: string;
}

export interface IndexHealthInfo {
  synced: boolean;
  current: boolean;
  documents: number;
  age_seconds?: number | null;
  last_error?: string | null;
  vectors_pending?: number;
  chunks?: number;
  last_sync_ms?: number | null;
  version_checks_skipped?: number;
  sync_count?: number;
  change_generation?: number;
  indexed_generation?: number;
  sync_task_active?: boolean;
}

export interface HealthResponse {
  status: string;
  adapter_mode: string;
  llm_model: string;
  tools_count: number;
  index?: IndexHealthInfo;
}

/**
 * Action chip metadata for interactive generative UI.
 * Compatible with the action tag protocol [[action:type|id|label]].
 */
export interface ChatActionChip {
  type: 'project' | 'roadmap' | 'contact' | 'link';
  id: string;
  label: string;
  data?: Record<string, unknown>;
  action?: string;
  payload?: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** Reasoned thought stream (from <think> tags or SSE event: thinking) */
  thinking?: string;
  /** True while thinking tokens or initial deliberation are in progress */
  isThinking?: boolean;
  /** Total elapsed time spent thinking in ms */
  thinkingDurationMs?: number;
  toolCalls?: ToolCallResult[];
  sources?: ChatSource[];
  citations?: ChatCitation[];
  actionPreview?: ActionPreviewMeta;
  /** Snapshot of the Topic / Lesson page open when the user sent this message. */
  pageContext?: PageContext;
  isRestored?: boolean;
  actionChips?: ChatActionChip[];
  status?: 'sending' | 'streaming' | 'complete' | 'error';
  timestamp: Date;
}

/** Persistent cross-Thread Owner Memory entry (ADR-0015 / ADR-0020). Strictly Owner-only. */
export type OwnerMemoryKind = 'profile' | 'techstack' | 'goal' | 'preference' | 'learning_note';
export type OwnerMemoryStatus = 'active' | 'pending' | 'archived';
export type OwnerMemorySource = 'explicit' | 'suggested' | 'observed';
export type OwnerMemoryTtlPreset = '1h' | '24h' | '7d' | '30d' | 'none';

export interface OwnerMemoryItem {
  id: string;
  kind: OwnerMemoryKind;
  scopeTopicSlug: string | null;
  content: string;
  source: OwnerMemorySource;
  status: OwnerMemoryStatus;
  replacesMemoryId?: string | null;
  useCount?: number;
  confidence?: number | null;
  validTo?: string | null;
  evidenceSnippet?: string | null;
  sourceThreadId?: string | null;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string | null;
}

export interface CreateOwnerMemoryInput {
  kind: OwnerMemoryKind;
  content: string;
  scopeTopicSlug?: string | null;
  ttl?: OwnerMemoryTtlPreset;
  validTo?: string | null;
}

export interface UpdateOwnerMemoryInput {
  kind?: OwnerMemoryKind;
  content?: string;
  scopeTopicSlug?: string | null;
  status?: OwnerMemoryStatus;
  ttl?: OwnerMemoryTtlPreset;
  validTo?: string | null;
  restoreReplacedId?: string;
}

export interface OwnerMemorySettings {
  id: string;
  memoryEnabled: boolean;
  autoObserveEnabled: boolean;
  lastSynthesizedAt?: string | null;
  lastSynthesisHash?: string | null;
  updatedAt?: string;
}

export type OwnerActivityEventType =
  | 'quiz_completed'
  | 'quiz_concept_gap'
  | 'memory_rejected'
  | 'memory_edited'
  | 'observation_feedback'
  | 'lesson_updated';

export interface LogMemoryActivityInput {
  eventType: OwnerActivityEventType;
  summary: string;
  topicSlug?: string | null;
  entityId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

export type LessonStatusValue = 'target' | 'learning' | 'known';

export interface RoadmapSummaryItem {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  icon?: string | null;
  order: number;
  isLocked?: boolean;
  _count?: {
    items: number;
  };
}

export interface RoadmapOutlineItem {
  id: string;
  slug: string;
  title: string;
  section: string | null;
  order: number;
}

export interface RoadmapOutlineResponse {
  roadmap: RoadmapSummaryItem;
  items: RoadmapOutlineItem[];
  sections: (string | null)[];
}

export interface CreateLessonInput {
  roadmapSlug: string;
  title: string;
  section?: string | null;
  description?: string;
  content?: string;
  status?: LessonStatusValue;
}

export interface CreatedLessonItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  section: string | null;
  order: number;
  roadmapSlug: string;
  createdAt: string;
  updatedAt: string;
}

export interface LatestThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isRestored?: boolean;
  contextMeta?: MessageContextMeta;
}

export interface LatestThreadResponse {
  threadId: string | null;
  messages: LatestThreadMessage[];
}

export interface ThreadSummary {
  threadId: string;
  title: string;
  matchedSnippet: string | null;
  lastMessageAt: string;
  messageCount: number;
  activeTopicSlug: string | null;
  activeTopicTitle: string | null;
  activeLessonTitle: string | null;
  isClosed: boolean;
}

export interface ThreadListResponse {
  threads: ThreadSummary[];
}

export interface ThreadFocusState {
  activeTopicSlug: string | null;
  activeTopicTitle: string | null;
  activeLessonId?: string;
  activeLessonTitle?: string;
  activeSection?: string;
}

export interface ThreadDetailResponse {
  threadId: string;
  messages: LatestThreadMessage[];
  state: ThreadFocusState | null;
}
