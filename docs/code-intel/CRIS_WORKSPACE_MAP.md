# BẢN ĐỒ KIẾN TRÚC & CẤU TRÚC XỬ LÝ LOGIC WORKSPACE CRIS (`crisne-website`)

> **Phiên bản:** 1.1.0 | **Commit:** `1dfcd0b` | **Mô hình:** GitNexus Code Intelligence  
> **Skill đi kèm:** `.agents/skills/cris-code-intel/` | **CLI Tra cứu:** `yarn intel`

---

## 1. TỔNG QUAN KIẾN TRÚC HỆ THỐNG (HYBRID ARCHITECTURE)

Dự án `crisne-website` hoạt động theo mô hình lai (Hybrid Full-Stack) gồm hai dịch vụ chính tương tác chặt chẽ:

1. **Next.js 16 App Router (TypeScript)**: Đóng vai trò Web UI, API Gateway, và Service Layer cho Roadmap, OwnerMemory, ThreadState, Private News, Storage.
2. **Python FastAPI Microservice (`roadmap-rag-assistant`)**: Đảm nhiệm AI Reasoning, Intent Routing P0-P8, Hybrid Vector Store (Gemini 768d + BM25 FTS), Active Recall Quiz, Concept Promotion, và thẻ `Preview` có cấu trúc.

```mermaid
graph TB
    subgraph Browser_Client ["Trình duyệt (Browser / Client)"]
        UI_Roadmap["Roadmap UI (Topics / Lessons)"]
        UI_Lexical["Lexical Notes Editor"]
        UI_FloatingBot["Floating Chatbot (Abot)"]
    end

    subgraph NextJS_AppRouter ["Next.js Fullstack (Port 3334)"]
        subgraph Gateway_Layer ["Gateway & Auth Boundary"]
            AuthCheck["NextAuth / write-access.ts<br/>(Owner vs Visitor)"]
            Proxy_Route["Same-Origin Proxy Route<br/>/api/roadmap-assistant/[...path]"]
            API_Roadmap["/api/v1/roadmaps/*"]
        end

        subgraph Service_Layer ["Domain Logic & Services"]
            RoadmapService["roadmapService.ts"]
            ReindexHook["rag-reindex.ts (after request)"]
        end

        subgraph Storage_Layer ["Persistence"]
            PrismaORM["Prisma Client"]
            SQLiteTurso[("Database (SQLite / Turso)")]
            S3R2[("Cloudflare R2 / AWS S3")]
        end
    end

    subgraph Python_Microservice ["Roadmap RAG Assistant (Python FastAPI - Port 8000)"]
        FastAPI_Server["FastAPI Router (/api/chat/stream, /confirm, /plan)"]
        IntentRouter["Intent Router (Phases P0-P8)"]

        subgraph AI_Engine ["AI Engines"]
            HybridRAG["Hybrid Retriever (BM25 FTS + Vector)"]
            InMemoryStore[("In-Memory Vector Store<br/>Gemini 768d")]
            CUDActions["Commands & SessionStore<br/>(Unified Preview / Quiz / Memory)"]
            GeminiLLM["Gemini / Groq LLM"]
        end

        LangfuseObs["Langfuse Observability & Tracing"]
    end

    %% Client calls
    UI_Roadmap --> API_Roadmap
    UI_FloatingBot --> Proxy_Route

    %% Gateway & Routing
    API_Roadmap --> RoadmapService --> PrismaORM
    PrismaORM --> SQLiteTurso

    %% Proxying to Python
    Proxy_Route -- "Forward (Bearer + x-actor)" --> FastAPI_Server
    FastAPI_Server --> IntentRouter
    IntentRouter -- "Query Route" --> HybridRAG --> InMemoryStore
    HybridRAG --> GeminiLLM
    IntentRouter -- "Write Route (Owner)" --> CUDActions
    CUDActions -- "Callback CUD" --> API_Roadmap
    RoadmapService --> ReindexHook -- "POST /internal/reindex" --> FastAPI_Server

    %% Observability
    FastAPI_Server --> LangfuseObs
```

---

## 2. 6 DOMAINS TRỌNG YẾU (COMMUNITIES)

| ID Domain                | Tên Domain                 | ADRs Quy định                                        | Trọng tâm Logic                                                                                                                                                                                                                                                        | Key Files                                                                                                                                                                                                           |
| ------------------------ | -------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `roadmap-learning`       | Roadmap & Learning         | ADR-0008, ADR-0009, ADR-0010, ADR-0014               | Quản lý Topic, Section (chuỗi tự do), Lesson, Lesson Status (`target`, `learning`, `known`), KnowledgeRelation                                                                                                                                                         | `lib/roadmap/*`, `logic/roadmap/roadmapService.ts`, `components/roadmap/*`, `app/api/v1/roadmaps/*`                                                                                                                 |
| `roadmap-assistant-abot` | Roadmap Assistant (Abot)   | ADR-0001..0004, ADR-0006, ADR-0011, 0012, 0015, 0017 | Trợ lý RAG AI, proxy cùng domain, router P0-P8, in-memory vector store, unified `Pending Action` / `Preview`, `OwnerMemory`, Quiz, Concept Promotion                                                                                                                   | `app/api/roadmap-assistant/*`, `roadmap-rag-assistant/rag_service/*`, `logic/roadmap/roadmapAssistantService.ts`                                                                                                    |
| `storage-media`          | Storage & Media            | N/A                                                  | S3/R2 client, image upload                                                                                                                                                                                                                                             | `app/api/upload-image/*`, `lib/r2-client.ts`                                                                                                                                                                        |
| `auth-security`          | Auth & Actor Model         | ADR-0002, ADR-0019, ADR-0022                         | NextAuth, site Owner-only trừ `/login` và Publication `/p/<token>`, `requireWriteAccess`, proxy `x-actor`, WebMCP read-only cho Owner                                                                                                                                  | `auth.ts`, `lib/auth/*`, `hooks/use-can-write.ts`, `rag_service/auth.py`, `rag_service/webmcp_planner.py`                                                                                                           |
| `observability`          | Observability & Golden Set | ADR-0003, ADR-0011                                   | Langfuse traces, feedback scores (Cris AI), Abot copy `traceId`, Golden set evals (`_routing`, `_answer`, `holdout`)                                                                                                                                                   | `lib/ai/langfuse.ts`, `app/api/chat/feedback/route.ts`                                                                                                                                                              |
| `private-news`           | Private News Reader        | ADR-0005, ADR-0016, ADR-0017, ADR-0019, ADR-0022     | Kho đọc tin private `/news` cho `Owner` (Publication `/p/<token>` cho News Item & Lesson), `/share` PWA Share Target, RSS Tier 1–2 (`allowAnyPublicDomain`, DNS pinning, backoff, OPML), `news-ingest-worker/` chuyên biệt, R2 private snapshot, `KnowledgeProvenance` | `app/(news)/*`, `components/news/*`, `lib/news/*`, `lib/r2-private.ts`, `app/api/news/*`, `app/api/ingest/route.ts`, `news-ingest-worker/*`, `lib/publication/*`, `app/(publication)/*`, `components/publication/*` |

---

## 3. BIỂU ĐỒ TRACE CÁC LUỒNG THỰC THI CỐT LÕI (EXECUTION FLOWS)

### Luồng 1: Hỏi đáp Kiến thức RAG với Abot (`FLOW_ABOT_CHAT_QUERY`)

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng (Visitor/Owner)
    participant UI as RoadmapAssistantChatbot.tsx
    participant Proxy as /api/roadmap-assistant/[...path]
    participant Agent as Python agent.py
    participant Router as intent_router.py (P0-P8)
    participant RAG as sources.py & retrieval/engine.py
    participant LLM as Google Gemini 2.5 Flash
    participant Obs as Langfuse Tracing

    User->>UI: Gửi câu hỏi về Topic
    UI->>Proxy: POST /api/roadmap-assistant/chat/stream
    Proxy->>Proxy: hasWriteAccess() ➔ Gán x-actor: owner / visitor
    Proxy->>Proxy: Rate limit check (Visitor: max 30/5min)
    Proxy->>Agent: Forward với Bearer RAG_INTERNAL_KEY
    Agent->>Obs: Bắt đầu traced_turn()
    Agent->>Router: IntentRouter.aroute() (Phases P0-P8)
    Router-->>Agent: Intent = KNOWLEDGE_QUERY + sub_intent (search | catalog | lesson_status)
    Note over Agent: catalog / lesson_status: trả lời từ dữ liệu (Visitor bị chặn với lesson_status).<br/>Handler không nhận câu ➔ rơi xuống tìm kiếm
    Agent->>RAG: HybridRagEngine.search_live_knowledge(query)
    RAG->>RAG: Hybrid Search (BM25 FTS + In-memory Gemini 768d vectors)
    RAG-->>Agent: Trả về danh sách bài học có độ liên quan cao
    Agent->>LLM: Gọi Gemini với SystemMessage + HumanMessage (Grounded Chunks, prompt_id/version -> Langfuse)
    LLM-->>Agent: Sinh token câu trả lời kèm trích dẫn (citations)
    Agent-->>Proxy: SSE Stream chunks (data: { token, sources, trace_id })
    Proxy-->>UI: SSE Stream chunks
    UI-->>User: Hiển thị typewriter effect + Badges trích dẫn
```

---

### Luồng 2: Thao tác CUD Roadmap qua Abot (`FLOW_ABOT_CUD_PREVIEW_CONFIRM`)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Owner
    participant UI as RoadmapAssistantChatbot.tsx
    participant Proxy as /api/roadmap-assistant/[...path]
    participant Router as intent_router.py
    participant Actions as commands.py (RoadmapCommands)
    participant Commands as commands.py
    participant NextAPI as Next.js /api/v1/roadmaps/items
    participant Prisma as Prisma DB (RoadmapItem)
    participant Reindex as rag-reindex.ts

    Owner->>UI: "Thêm bài Prompt Engineering vào section LLM của topic AI"
    UI->>Proxy: POST /api/roadmap-assistant/chat/stream
    Proxy->>Proxy: hasWriteAccess() = true ➔ x-actor: owner
    Proxy->>Router: IntentRouter.aroute() ➔ Intent: ROADMAP_CUD, write: CONFIRM
    Router->>Actions: handle_cud()
    Actions->>Actions: Lưu PendingAction (7 slot hợp nhất RAM, TTL 600s) + build_action_preview_event()
    Actions-->>UI: SSE event action_preview { action_id, kind, confirmable: true }
    UI-->>Owner: MessageItem (!isRestored && confirmable) ➔ ConfirmActions

    Owner->>UI: Bấm nút "Xác nhận" (hoặc gõ "ok")
    UI->>Proxy: POST /api/roadmap-assistant/chat/confirm { thread_id, titles?, target? }
    Proxy->>Commands: confirm_pending_action() (write_granted)
    Commands->>NextAPI: POST/PATCH /api/v1/roadmaps/items* | /api/v1/memories
    NextAPI->>Prisma: prisma.roadmapItem.* / prisma.ownerMemory.*
    NextAPI->>Reindex: after(notifyRoadmapChanged) (hoặc notifyOwnerMemoryChanged)
    Commands-->>UI: event change_review (ChangeSet thêm/cập nhật/xoá) ➔ ChangeReviewCard
    Reindex--)Agent: POST /internal/reindex (Python microservice nạp lại vector)
```

---

### Luồng bổ sung (ADR-0012..ADR-0019 & Batch A–C)

- **`FLOW_ABOT_OWNER_MEMORY_MANAGE`**: `roadmap-rag-assistant/rag_service/domains/roadmap/memory_commands.py#handle_memory_command` · `roadmap-rag-assistant/rag_service/core/memory/extractor.py#has_memory_signal` / `#maybe_suggest_memories` · `roadmap-rag-assistant/rag_service/domains/roadmap/observations.py#synthesize_owner_observations` / `#prune_stale_observations` · `roadmap-rag-assistant/rag_service/core/memory/store.py#list_active` · `app/api/v1/memories/route.ts#PATCH` · `app/api/v1/memories/settings/route.ts` · `app/api/v1/memories/activity-events/route.ts` · `app/api/v1/memories/activity-snapshot/route.ts` · `roadmap-rag-assistant/sdk/typescript/src/react/components/OwnerMemorySheet.tsx#OwnerMemorySheet`.
- **`FLOW_ABOT_ACTIVE_RECALL_QUIZ`**: `roadmap-rag-assistant/rag_service/domains/roadmap/quiz_commands.py#handle_quiz_command` · `#handle_active_quiz_turn` · `#classify_quiz_gaps` (chuyển tiếp lỗ hổng kiến thức sang `pending_concept_promotion` nối sau `pending_status_change`).
- **`FLOW_ABOT_CONCEPT_PROMOTION`**: `roadmap-rag-assistant/rag_service/domains/roadmap/lesson_content.py#handle_concept_promotion` / `#build_concept_promotion_proposal` (`include_owner_memory=False`, mặc định `status="target"`, không tạo Provenance) · `roadmap-rag-assistant/rag_service/domains/roadmap/linking_advisor.py#advise_concept_promotion` · `roadmap-rag-assistant/rag_service/domains/roadmap/commands.py#_handle_pending_concept_promotion` · `roadmap-rag-assistant/rag_service/execution/executor.py#schedule_local_rag_sync`.
- **`FLOW_ABOT_WEBMCP_SAFETY`**: `components/roadmap/RoadmapWebMcpRegistrar.tsx#RoadmapWebMcpRegistrar` · `hooks/use-roadmap-webmcp.ts#useRoadmapWebMcpTools` (chỉ mount khi `canWrite === true`) · `roadmap-rag-assistant/rag_service/api/routes.py#plan` · `roadmap-rag-assistant/rag_service/webmcp_planner.py#plan_webmcp_call` (read-only tools cho Owner, chuyển hướng lệnh ghi sang `Preview` -> `ok`).
- **`FLOW_ABOT_THREAD_HISTORY`**: `roadmap-rag-assistant/sdk/typescript/src/react/components/ThreadHistorySheet.tsx#ThreadHistorySheet` · `roadmap-rag-assistant/sdk/typescript/src/react/useThreadHistory.ts#useThreadHistory` · `app/api/roadmap-assistant/threads/route.ts#GET` · `app/api/roadmap-assistant/threads/[threadId]/route.ts#PATCH` · `#DELETE` (Owner-only Dialog Modal từ menu `Tùy chọn` `Gần đây`, tìm kiếm có/không dấu, chuyển hẳn sang `Thread` đang mở).
- **`FLOW_GLOBAL_SEARCH_CMD_K`**: `components/search/GlobalSearchPalette.tsx#GlobalSearchPalette` · `lib/search/search-controller.ts#openGlobalSearch` · `logic/search/searchService.ts#fetchGlobalSearch` · `app/api/v1/search/route.ts#GET` · `lib/search/global-search.ts#searchGlobalWorkspace` · `lib/search/text-match.ts#extractHighlightedSnippet` (Owner-only `Cmd+K`, tìm không dấu gộp Topic, Lesson kèm `#anchor` & Lesson Status, NewsItem không gồm `dismissed`).
- **`FLOW_ABOT_SLASH_ACTIONS`**: `roadmap-rag-assistant/sdk/typescript/src/react/components/ChatComposer.tsx#ChatComposer` · `AddContextMenu.tsx#AddContextMenu` · `SlashCommandPopover.tsx#SlashCommandPopover` · `roadmap-rag-assistant/rag_service/domains/roadmap/slash_commands.py#SlashCommandMixin` · `quiz_commands.py#QuizCommands` (`/quiz <Topic>` gợi ý danh sách bài quiz phù hợp + chips `suggestions`, `/review`, `/next`, `/status`, `/topics`, `/draft`, `/remember`, `/gmail`).
- **`FLOW_ABOT_GMAIL_CONNECTOR`**: `app/api/v1/connectors/gmail/**` · `lib/connectors/gmail-service.ts#queryConnectedGmail` · `lib/connectors/crypto.ts#encryptSecret` · `roadmap-rag-assistant/sdk/typescript/src/react/components/GmailConnectorDialog.tsx#GmailConnectorDialog` · `roadmap-rag-assistant/rag_service/domains/roadmap/gmail_connector.py#ConnectorMixin` (kết nối 1 Gmail `gmail.readonly` cho Owner qua PKCE, mã hóa AES-256-GCM trong `OwnerConnector`, lọc OTP/HTML/cấm vào `OwnerMemory`).
- **`FLOW_PUBLICATION_LINK`** (ADR-0022, ADR-0037): `lib/publication/outline-adapter.ts#findLessonInScope` · `components/publication/PublicationControl.tsx#PublicationControl` · `app/api/news/[id]/publication/route.ts#POST` · `app/api/v1/roadmaps/items/[id]/publication/route.ts#POST` · `lib/publication/service.ts#publish` / `#unpublish` / `#resolvePublication` · `middleware.ts` (chỉ miễn auth cho tiền tố `/p/`) · `app/(publication)/p/[token]/page.tsx#PublicationPage` · `lib/publication/news-item-adapter.ts#loadPublicNewsItem` · `lib/publication/lesson-adapter.ts#loadPublicLesson` (allowlist, 404 chung cho token sai/thu hồi/item ẩn, `noindex` + `no-referrer`, không có Abot). Bản Markdown cho agent: `app/(publication)/p/[token]/markdown/route.ts#GET` (rewrite `/p/<token>.md` và `Accept: text/markdown` trong `next.config.ts`), dùng chung `lib/publication/load.ts#loadPublication`. Owner đổi token về bản gốc qua `app/api/v1/publications/[token]/route.ts#GET` (tool `cgent_read_publication`).

---

### Luồng 3: Cập nhật Lesson Status (`FLOW_LESSON_STATUS_UPDATE`)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Owner
    participant Badge as LessonStatus.tsx
    participant API as /api/v1/roadmaps/items/[id]
    participant Guard as requireWriteAccess()
    participant Prisma as Prisma (RoadmapItem)

    Owner->>Badge: Click chuyển trạng thái ('target' ➔ 'learning' ➔ 'known')
    Badge->>Badge: Optimistic UI update
    Badge->>API: PATCH /api/v1/roadmaps/items/[id] { status: 'learning' }
    API->>Guard: requireWriteAccess(req)
    alt Không phải Owner
        Guard-->>API: 401 Unauthorized
        API-->>Badge: 401 Error (Rollback UI)
    else Là Owner hợp lệ
        Guard-->>API: Allow
        API->>API: isLessonStatus(status) == true
        API->>Prisma: prisma.roadmapItem.update({ data: { status, statusUpdatedAt: now() } })
        Prisma-->>API: Updated item
        API-->>Badge: 200 OK
    end
```

---

## 4. MA TRẬN API ROUTE TO HANDLER (ROUTE MAP)

| Method                  | Path                                                                                                                                                   | Quyền (Auth)                   | Domain                   | Controller / Handler File                                                                                                | Triggered Flow                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| `GET`                   | `/`                                                                                                                                                    | None                           | `roadmap-learning`       | `app/page.tsx`                                                                                                           | View Publication Hub                |
| `GET`                   | `/[topicSlug]`                                                                                                                                         | None                           | `roadmap-learning`       | `app/[topicSlug]/page.tsx`                                                                                               | View Topic Syllabus                 |
| `GET`                   | `/[topicSlug]/[lessonSlug]`                                                                                                                            | None                           | `roadmap-learning`       | `app/[topicSlug]/[lessonSlug]/page.tsx`                                                                                  | View Editorial Lesson               |
| `GET`                   | `/topic/[topicSlug]`                                                                                                                                   | None                           | `roadmap-learning`       | `app/topic/[topicSlug]/page.tsx`                                                                                         | 308 Redirect to Topic               |
| `GET`                   | `/lessons/[lessonSlug]`                                                                                                                                | None                           | `roadmap-learning`       | `app/lessons/[lessonSlug]/page.tsx`                                                                                      | 308 Redirect to Lesson              |
| `GET`                   | `/topic/[topicSlug]/[itemSlug]`                                                                                                                        | None                           | `roadmap-learning`       | `app/topic/[topicSlug]/[itemSlug]/page.tsx`                                                                              | 308 Redirect to Lesson              |
| `GET`                   | `/api/v1/roadmaps`                                                                                                                                     | None                           | `roadmap-learning`       | `app/api/v1/roadmaps/route.ts#GET`                                                                                       | List Topics                         |
| `POST`                  | `/api/v1/roadmaps`                                                                                                                                     | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/route.ts#POST`                                                                                      | Create Topic                        |
| `GET`                   | `/api/v1/roadmaps/[slug]`                                                                                                                              | None                           | `roadmap-learning`       | `app/api/v1/roadmaps/[slug]/route.ts#GET`                                                                                | Topic Detail                        |
| `PATCH`                 | `/api/v1/roadmaps/[slug]`                                                                                                                              | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/[slug]/route.ts#PATCH`                                                                              | Update Topic                        |
| `DELETE`                | `/api/v1/roadmaps/[slug]`                                                                                                                              | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/[slug]/route.ts#DELETE`                                                                             | Delete Topic                        |
| `PATCH`                 | `/api/v1/roadmaps/[slug]/sections`                                                                                                                     | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/[slug]/sections/route.ts#PATCH`                                                                     | Rename Section (ADR-0009)           |
| `DELETE`                | `/api/v1/roadmaps/[slug]/sections`                                                                                                                     | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/[slug]/sections/route.ts#DELETE`                                                                    | Dissolve Section                    |
| `POST`                  | `/api/v1/roadmaps/items`                                                                                                                               | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/route.ts#POST`                                                                                | Create Lesson                       |
| `GET`                   | `/api/v1/roadmaps/items/[id]`                                                                                                                          | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/[id]/route.ts#GET`                                                                            | Get Lesson by ID/Slug               |
| `GET`                   | `/api/v1/roadmaps/signals`                                                                                                                             | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/signals/route.ts#GET`                                                                               | Contradicts & News Queue            |
| `PATCH`                 | `/api/v1/roadmaps/items/[id]`                                                                                                                          | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/[id]/route.ts#PATCH`                                                                          | Update Lesson & Status              |
| `PATCH`                 | `/api/v1/roadmaps/items/[id]/content`                                                                                                                  | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/[id]/content/route.ts#PATCH`                                                                  | Update HTML Content                 |
| `DELETE`                | `/api/v1/roadmaps/items/[id]`                                                                                                                          | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/[id]/route.ts#DELETE`                                                                         | Delete Lesson                       |
| `POST`                  | `/api/v1/roadmaps/items/reorder`                                                                                                                       | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/reorder/route.ts#POST`                                                                        | Reorder Lessons                     |
| `GET`                   | `/api/v1/roadmaps/full-export`                                                                                                                         | None                           | `roadmap-learning`       | `app/api/v1/roadmaps/full-export/route.ts#GET`                                                                           | RAG Export Corpus                   |
| `GET`                   | `/api/v1/search`                                                                                                                                       | Owner Only                     | `roadmap-learning`       | `app/api/v1/search/route.ts#GET`                                                                                         | `FLOW_GLOBAL_SEARCH_CMD_K`          |
| `POST`                  | `/api/roadmap-assistant/[...path]`                                                                                                                     | None (Actor Header)            | `roadmap-assistant-abot` | `app/api/roadmap-assistant/[...path]/route.ts#forward`                                                                   | Proxy to Python Service             |
| `GET`                   | `/api/roadmap-assistant/thread`                                                                                                                        | Owner Only                     | `roadmap-assistant-abot` | `app/api/roadmap-assistant/thread/route.ts#GET`                                                                          | Restore Owner Thread (`isRestored`) |
| `GET`                   | `/api/roadmap-assistant/threads`                                                                                                                       | Owner Only                     | `roadmap-assistant-abot` | `app/api/roadmap-assistant/threads/route.ts#GET`                                                                         | `FLOW_ABOT_THREAD_HISTORY`          |
| `GET/PATCH/DELETE`      | `/api/roadmap-assistant/threads/[threadId]`                                                                                                            | Owner Only                     | `roadmap-assistant-abot` | `app/api/roadmap-assistant/threads/[threadId]/route.ts`                                                                  | `FLOW_ABOT_THREAD_HISTORY`          |
| `GET/PATCH/POST`        | `/api/v1/connectors/gmail/auth` · `/callback` · `/status` · `/config` · `/disconnect` · `/query`                                                       | Owner Only                     | `roadmap-assistant-abot` | `app/api/v1/connectors/gmail/**`                                                                                         | `FLOW_ABOT_GMAIL_CONNECTOR`         |
| `POST`                  | `/api/chat/stream`                                                                                                                                     | Internal Bearer                | `roadmap-assistant-abot` | `rag_service/api/routes.py#chat_stream`                                                                                  | RAG SSE Stream                      |
| `POST`                  | `/api/chat/confirm` · `/api/chat/cancel`                                                                                                               | Internal Bearer                | `roadmap-assistant-abot` | `rag_service/api/routes.py#confirm_action`                                                                               | Execute / Cancel Pending Action     |
| `POST`                  | `/api/chat/plan`                                                                                                                                       | Internal Bearer                | `roadmap-assistant-abot` | `rag_service/api/routes.py#plan`                                                                                         | WebMCP Read-Only Planner            |
| `GET/POST/PATCH/DELETE` | `/api/v1/memories` · `/api/v1/memories/[id]` · `/api/v1/memories/settings` · `/api/v1/memories/activity-events` · `/api/v1/memories/activity-snapshot` | Owner Only                     | `roadmap-assistant-abot` | `app/api/v1/memories/**`                                                                                                 | `FLOW_ABOT_OWNER_MEMORY_MANAGE`     |
| `POST`                  | `/api/roadmap-assistant/memories/observations/refresh`                                                                                                 | Owner Only (Proxy 403 Visitor) | `roadmap-assistant-abot` | `app/api/roadmap-assistant/[...path]/route.ts` -> `rag_service/api/routes.py#refresh_owner_observations`                 | `FLOW_ABOT_OWNER_MEMORY_MANAGE`     |
| `POST`                  | `/api/upload-image`                                                                                                                                    | Owner Only                     | `storage-media`          | `app/api/upload-image/route.ts#POST`                                                                                     | S3 / R2 Upload                      |
| `GET`                   | `/news` · `/news/sources` · `/share`                                                                                                                   | Owner Only                     | `private-news`           | `app/(news)/**`                                                                                                          | Private News Inbox & PWA            |
| `POST`                  | `/api/ingest`                                                                                                                                          | Owner Only                     | `private-news`           | `app/api/ingest/route.ts#POST`                                                                                           | `FLOW_NEWS_INGEST_PIPELINE`         |
| `GET`                   | `/api/news` · `/api/news/[id]` · `/api/news/worker-health`                                                                                             | Owner Only                     | `private-news`           | `app/api/news/**`                                                                                                        | `FLOW_NEWS_FEED_BROWSE_AND_STATE`   |
| `PATCH`                 | `/api/news/[id]` · `DELETE /api/news/[id]` · `POST /api/news/mark-read` · `POST /api/news/bulk`                                                        | Owner Only                     | `private-news`           | `app/api/news/**`                                                                                                        | `FLOW_NEWS_FEED_BROWSE_AND_STATE`   |
| `POST`                  | `/api/news/[id]/reingest` · `/api/news/[id]/resummarize` · `/api/news/[id]/analyze` · `/api/news/jobs/[id]/stage`                                      | Owner Only                     | `private-news`           | `app/api/news/**`                                                                                                        | `FLOW_NEWS_INGEST_PIPELINE`         |
| `PATCH`                 | `/api/news/[id]/analyze`                                                                                                                               | Owner Only                     | `private-news`           | `app/api/news/[id]/analyze/route.ts#PATCH`                                                                               | `FLOW_NEWS_FEED_BROWSE_AND_STATE`   |
| `POST`                  | `/api/news/archive`                                                                                                                                    | Owner Only                     | `private-news`           | `app/api/news/archive/route.ts#POST`                                                                                     | `FLOW_NEWS_FEED_BROWSE_AND_STATE`   |
| `POST`                  | `/api/news/agent` | Owner Only | `private-news` | `app/api/news/agent/route.ts#POST` | `FLOW_NEWS_FEED_BROWSE_AND_STATE` |
| `POST`                  | `/api/news/lifecycle`                                                                                                                                    | Owner Only                     | `private-news`           | `app/api/news/lifecycle/route.ts#POST`                                                                                     | `FLOW_NEWS_FEED_BROWSE_AND_STATE`   |
| `GET/POST`              | `/api/news/cron`                                                                                                                                       | Owner / Cron Secret            | `private-news`           | `app/api/news/cron/route.ts`                                                                                             | `FLOW_NEWS_RSS_CRON_SYNC`           |
| `POST`                  | `/api/news/sources/preview`                                                                                                                            | Owner Only                     | `private-news`           | `app/api/news/sources/preview/route.ts#POST`                                                                             | `FLOW_NEWS_RSS_CRON_SYNC`           |
| `GET/POST`              | `/api/news/sources/opml`                                                                                                                               | Owner Only                     | `private-news`           | `app/api/news/sources/opml/route.ts`                                                                                     | `FLOW_NEWS_RSS_CRON_SYNC`           |
| `GET`                   | `/api/news/sources/[id]/scans`                                                                                                                         | Owner Only                     | `private-news`           | `app/api/news/sources/[id]/scans/route.ts#GET`                                                                           | `FLOW_NEWS_RSS_CRON_SYNC`           |
| `POST`                  | `/api/news/sources/jobs/claim` · `/api/news/sources/jobs/[id]/complete`                                                                                | Owner Only                     | `private-news`           | `app/api/news/sources/jobs/**`                                                                                           | `FLOW_NEWS_RSS_CRON_SYNC`           |
| `POST`                  | `/api/news/draft-lesson` · `/api/news/process-batch`                                                                                                   | Owner Only                     | `private-news`           | `app/api/news/draft-lesson/route.ts` · `app/api/news/process-batch/route.ts`                                             | `FLOW_NEWS_ADD_TO_LESSON`           |
| `POST`                  | `/api/news/[id]/match-lessons` · `/api/news/match-batch` · `/api/news/[id]/ask-abot`                                                                   | Owner Only                     | `private-news`           | `app/api/news/[id]/match-lessons/route.ts` · `app/api/news/match-batch/route.ts` · `app/api/news/[id]/ask-abot/route.ts` | `FLOW_ABOT_LINKING_AND_PROVENANCE`  |
| `POST/DELETE`           | `/api/news/[id]/publication` · `/api/v1/roadmaps/items/[id]/publication`                                                                               | Owner Only                     | `private-news`           | `app/api/news/[id]/publication/route.ts` · `app/api/v1/roadmaps/items/[id]/publication/route.ts`                         | `FLOW_PUBLICATION_LINK`             |
| `POST`                  | `/internal/ask-news-context`                                                                                                                           | Internal Key                   | `roadmap-assistant-abot` | `rag_service/api/routes.py#ask_news_context_internal`                                                                    | `FLOW_ABOT_LINKING_AND_PROVENANCE`  |
| `GET`                   | `/p/[token]`                                                                                                                                           | None (token)                   | `private-news`           | `app/(publication)/p/[token]/page.tsx`                                                                                   | `FLOW_PUBLICATION_LINK`             |
| `GET` | `/p/[token]/markdown` (`/p/<token>.md`) | None (token) | `private-news` | `app/(publication)/p/[token]/markdown/route.ts` | `FLOW_PUBLICATION_LINK` |
| `GET` | `/api/v1/publications/[token]` | Owner Only | `private-news` | `app/api/v1/publications/[token]/route.ts` | `FLOW_PUBLICATION_LINK` |
| `POST/DELETE` | `/api/v1/roadmaps/[slug]/publication` · `/api/v1/roadmaps/[slug]/sections/publication` | Owner Only | `roadmap-learning` | `app/api/v1/roadmaps/[slug]/publication/route.ts` | `FLOW_PUBLICATION_LINK` |
| `GET` | `/p/[token]/l/[slug]` (`.md`) | None (token) | `private-news` | `app/(publication)/p/[token]/l/[slug]/page.tsx` | `FLOW_PUBLICATION_LINK` |
| `GET`                   | `/api/v1/roadmaps/items/[id]/provenance`                                                                                                               | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/[id]/provenance/route.ts#GET`                                                                 | `FLOW_NEWS_ADD_TO_LESSON`           |
| `GET`                   | `/api/v1/roadmaps/provenance/[id]/snapshot`                                                                                                            | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/provenance/[id]/snapshot/route.ts#GET`                                                              | `FLOW_NEWS_ADD_TO_LESSON`           |
| `GET/POST/PATCH/DELETE` | `/api/v1/roadmaps/items/[id]/relations`                                                                                                                | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/items/[id]/relations/route.ts`                                                                      | `FLOW_ABOT_LINKING_AND_PROVENANCE`  |
| `GET`                   | `/api/v1/roadmaps/provenance-by-lessons`                                                                                                               | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/provenance-by-lessons/route.ts#GET`                                                                 | `FLOW_ABOT_LINKING_AND_PROVENANCE`  |
| `GET/PUT`               | `/api/v1/roadmaps/embedding-cache`                                                                                                                     | Owner Only                     | `roadmap-learning`       | `app/api/v1/roadmaps/embedding-cache/route.ts`                                                                           | `FLOW_ABOT_CHAT_QUERY`              |
| `GET/PATCH/POST`        | `/api/v1/connectors/github/status` · `/api/v1/connectors/github/config` · `/api/v1/connectors/github/scan` · `/api/v1/connectors/github/disconnect`    | Owner Only                     | `roadmap-assistant-abot` | `app/api/v1/connectors/github/**`                                                                                        | `FLOW_ABOT_GMAIL_CONNECTOR`         |

---

## 5. BẢNG QUY TẮC BẤT BIẾN & ADR THAM CHIẾU

- **ADR-0001**: Trợ lý Roadmap phải luôn chạy trên dịch vụ Python FastAPI tách biệt.
- **ADR-0002**: Trình duyệt tuyệt đối không gọi trực tiếp Python service; bắt buộc thông qua Same-origin proxy `/api/roadmap-assistant` để bảo vệ phân quyền Actor.
- **ADR-0003**: Feedback người dùng (vote 👍/👎) thuộc quản lý của Langfuse.
- **ADR-0004**: Vector embeddings dùng Google Gemini (`gemini-embedding-001` 3072d ở Abot; 768d ở Cris AI TS).
- **ADR-0005**: Môi trường production sử dụng Turso (libSQL edge db) tương thích SQLite.
- **ADR-0006**: RAG Assistant sử dụng in-memory vector search trên RAM (pure-Python cosine trong `hybrid.py` + BM25 FTS) để đảm bảo độ trễ thấp và đơn giản hóa kiến trúc.
- **ADR-0007**: Thuật ngữ tuân thủ `GLOSSARY.md`, nhưng chấp nhận các từ đồng nghĩa trong mục `_Also_` đã tồn tại trong codebase.
- **ADR-0008**: Loại bỏ cấu trúc nhóm `level` trung gian; Topic trực tiếp chứa các bài học.
- **ADR-0009** (superseded by ADR-0024): Section từng là chuỗi tự do trên `RoadmapItem`; nay được nâng cấp thành `RoadmapSection` có thứ tự độc lập ở `ADR-0024`.
- **ADR-0010**: Lesson Status gồm 3 trạng thái (`target`, `learning`, `known`), phản ánh tiến trình của Owner, ẩn với Visitor và mặc định là `known` (bài mới từ Concept Promotion / News Integrate mặc định `target`).
- **ADR-0011**: Bỏ Knowledge Triage; Langfuse giữ Feedback (`Cris AI` 👍/👎 giữ nguyên) và Golden Set; Abot giữ tắt nút 👍/👎 (`onFeedback` tắt theo Q3 Option A), giữ nút `ID` copy `traceId` cho Owner.
- **ADR-0012**: Lịch sử và ngữ cảnh `Topic`/`Lesson` của Thread Owner lưu ở Turso (`ThreadState`, `ThreadMessage` schema tối giản); Thread Visitor và mọi `Pending Action` chỉ nằm trong RAM (TTL 600s).
- **ADR-0013** (superseded by ADR-0014): URL bài học phẳng `/lessons/[lessonSlug]`. Phần `RoadmapItem.slug` duy nhất toàn cục và `SlugRedirect` vẫn giữ.
- **ADR-0014**: Topic ở `/[topicSlug]`, Lesson ở `/[topicSlug]/[lessonSlug]#[headingSlug]`; slug Topic không trùng route gốc (`lib/roadmap/paths.ts`); URL cũ 308 về URL mới.
- **ADR-0015** (superseded by ADR-0020): `Owner Memory` lưu ở Turso, thay thế và mở rộng sang mô hình 4 lớp / Rovo 2-tab ở `ADR-0020`.
- **ADR-0016**: `news-ingest-worker` là service Python riêng, chỉ trích xuất và tóm tắt từng NewsItem; mọi suy luận đối chiếu với Lesson thuộc Abot.
- **ADR-0017**: Provenance theo từng câu: marker rỗng `<span data-provenance-ref="<uuid>">` trong `RoadmapItem.content`, metadata ở `KnowledgeProvenance`; chỉ Owner thấy, nạp phía client (`useLessonProvenance`), không vào index Abot; marker mất thì thành "Nguồn tham khảo của bài" (`FLOW_NEWS_ADD_TO_LESSON`); concept promotion từ chat không tạo Provenance.
- **ADR-0018** (superseded by ADR-0019): Từng mở Public News; đã thay thế hoàn toàn.
- **ADR-0020**: Nâng cấp `Owner Memory` theo mô hình Rovo 2-tab (`Explicit` vs `Observations`), bảng `OwnerPreference` (kill-switches) & `OwnerActivityEvent` (tổng hợp 30d/7d kèm negative signals), lọc secret/PII/XML control tag, cách ly Lesson draft mặc định, xoá cứng theo Topic khi xoá Topic, và eval module độc lập `evals/memory/`.
- **ADR-0021**: Nút `+ Add Context` góc trái `ChatComposer` (Unified 2-Row Card), `Actions (Slash)` với `/quiz` gợi ý `Topic` → danh sách bài quiz phù hợp (`suggestions`), cột `ThreadMessage.contextJson` khôi phục chip ngữ cảnh, và 1 `Gmail Connector` (`OwnerConnector`) cấp quyền đọc `gmail.readonly`, mã hóa AES-256-GCM tái sử dụng `AUTH_GOOGLE_ID`/`SECRET`.
- **ADR-0019** (superseded by ADR-0022): Site chỉ dành cho Owner, trừ `/login`; không còn Public News, `/feed-ingestion` redirect sang `/news`; route riêng tư tự kiểm `requireWriteAccess` vì middleware cho qua request có header key; WebMCP chỉ đăng ký read-only khi `canWrite === true`.
- **ADR-0022**: Giữ ADR-0019, chỉ mở thêm Publication `/p/<token>`: link unlisted read-only cho News Item và Lesson, token 24 byte là quyền đọc duy nhất, nội dung live, thu hồi bằng cách xoá dòng `Publication` (FK riêng + Cascade), adapter allowlist, `noindex` + `no-referrer`, không có Abot.
- **ADR-0023**: Mở rộng `news-ingest-worker` nhận thêm `SourceDiscoveryJob` (`/api/news/sources/jobs/claim` & `complete`) dò danh sách URL mới cho `NewsSource` không có RSS (`tiktok_profile`, `github_release`, `youtube_channel`, `web_changelog`), trả mảng URL về Next.js khử trùng và tạo `IngestJob` (hoặc `lazySummarize` metadata-only); worker vẫn không chạm thẳng DB hay đọc `Topic`/`Lesson`.
- **ADR-0024**: Nâng cấp Section thành model `RoadmapSection` có thứ tự `order` độc lập (giữ được chương rỗng, sắp xếp lại chương) kèm khoá ngoại tuỳ chọn `RoadmapItem.sectionId` đồng bộ hai chiều với chuỗi `RoadmapItem.section`; UI hiển thị `"Chương"`, code giữ `Section`.
- **ADR-0025**: Bổ sung các cột FSRS-lite (`reviewIntervalDays`, `nextReviewAt`, `easeScore`) trên `RoadmapItem` (chỉ Owner thấy, không reindex RAG khi cập nhật) và lệnh `/digest` tổng hợp bài đến hạn ôn cùng tiến độ học tập.
- **ADR-0026**: Mở rộng `OwnerConnector` cho `provider="github"` (chỉ đọc tối đa 4 file manifest dependency `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, mã hoá PAT bằng AES-256-GCM), lệnh `/radar` gợi ý khoảng trống công nghệ qua cổng `Preview -> ok`, và quan hệ `prerequisite` giữa các Lesson.
- **ADR-0027** (superseded by ADR-0028): Bổ sung `packages/cgent-mcp` (`stdio` MCP Server cục bộ cho Coding Agent IDE của `Owner`), gọi qua Next.js Gateway bằng `x-admin-key`, tách 5 Read tools + 4 Change tools, mở `/mcp/retrieve` và `/mcp/action-queue` (0 LLM call) trên `Cbot` kèm fallback sang `/api/v1/search` & `/api/v1/roadmaps/signals`, và mặc định nối `append` để bảo toàn marker `Provenance`.
- **ADR-0028** (superseded by ADR-0029): Mở rộng `packages/cgent-mcp` lên 12 tools (thêm `cgent_save_topic`, `cgent_delete_topic`, `cgent_delete_lesson`) với chốt chặn `confirmDelete=true` tường minh cho thao tác xoá.
- **ADR-0029** (superseded by ADR-0030): Đồng bộ toàn diện 16 tools (6 Read + 10 Change) trên `packages/cgent-mcp` bao phủ `Section`, `KnowledgeRelation`, vòng đời Rovo `Owner Memory`, duyệt `/news` (strip `publicationToken`) và chưng cất `Provenance` cấp câu.
- **ADR-0030** (superseded by ADR-0031): Kế thừa 16 tools của `ADR-0029`, bổ sung MCP Resource riêng tư `cgent://contracts/editorial` (thay vì mở `public/llms.txt` trái `ADR-0022`), chốt chặn `validateLessonMarkdown` (chặn thẻ nội bộ/secret/placeholder/thiếu `H2` + cảnh báo AI-slop) trên `cgent_save_lesson`, và từng ủy quyền `/api/news/draft-lesson` về `Cbot`.
- **ADR-0031**: Tách mặt phẳng Đọc / Ghi (Agent CQRS): đặt `CBOT_READONLY_MODE=true` mặc định để `Cbot` chuyên Read-only RAG & `/quiz` FSRS check-in (`0` LLM write token server), chuyển mặt phẳng Ghi & tổng hợp `/news -> Lesson` sang Coding Agent IDE (`packages/cgent-mcp`, `useCbotDraft=false` mặc định, `1 News -> N Lessons`), bổ sung `replace_h2` bảo toàn `Provenance` (`ADR-0017`), và chuyển `ProcessNewsSheet` sang luồng 0-LLM + 1-tap `Chép lệnh cgent`.
- **ADR-0032**: Bổ sung cho `ADR-0023` hai khoá tuỳ chọn trong `NewsSource.configJson` (`crawlSince` mặc định theo thời điểm tạo cho `tiktok_profile` mới, và `autoDeepSummarize` opt-in loại trừ nhau với `lazySummarize`): `/share` (`public/sw.js` & `ShareTargetClient`) cho phép Owner chọn lưu riêng video TikTok hoặc lưu thêm hồ sơ `@handle` làm `News Source`; `news-ingest-worker` dò dư buffer `+3` video ghim kèm fallback Snowflake ID, Next.js lọc `publishedAt >= crawlSince` trước khi cắt `maxItems`, và `claimNextIngestJob` tắt `skipHeavyMedia` (giữ `forceDeep=false`) để ưu tiên caption trước Whisper/Vision.
- **ADR-0035**: Bổ sung cho `ADR-0031` và `ADR-0016`: `cgent_capture_news_url` nhận `tldr` + `takeaways` do Coding Agent soạn, `/api/ingest` tạo `NewsItem` `ready` kèm `IngestJob` loại `extract`; worker chỉ claim loại này khi khai báo `supportedKinds` có `extract`, luôn `skipHeavyMedia`, không gọi LLM và báo outcome `extracted` để Next.js lưu snapshot R2 mà giữ nguyên tóm tắt của agent. Web `/share`, cron và Gmail giữ job `process` như cũ.
