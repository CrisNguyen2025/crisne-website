---
task_id: "TASK-news-factory-001"
branch: "feat/news-factory"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "COMPLETED"
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 1

boundaries:
  allowed_to_modify:
    - "roadmap-rag-assistant/rag_service/domains/roadmap/news_lesson_draft.py"
    - "roadmap-rag-assistant/rag_service/api/routes.py"
    - "roadmap-rag-assistant/rag_service/api/schemas.py"
    - "roadmap-rag-assistant/rag_service/observability.py"
    - "roadmap-rag-assistant/tests/test_news_lesson_draft.py"
  continues_dirty: []
  read_only_references:
    - "AGENTS.md"
    - "GLOSSARY.md"
    - ".handoff/PLAN-news-factory.md"
    - ".handoff/PLAN-knowledge-acquisition.md"
    - "docs/adr/0006-in-memory-vector-search.md"
    - "docs/adr/0016-news-ingest-worker-separate-service.md"
    - "docs/adr/0017-owner-only-statement-provenance.md"
    - "roadmap-rag-assistant/rag_service/domains/roadmap/lesson_content.py"
    - "roadmap-rag-assistant/rag_service/domains/roadmap/linking_advisor.py"
    - "roadmap-rag-assistant/rag_service/core/prompting.py"
    - "roadmap-rag-assistant/rag_service/pii.py"
    - "roadmap-rag-assistant/tests/test_suggest_news_groups.py"
    - "roadmap-rag-assistant/tests/test_lesson_content.py"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "roadmap-rag-assistant/requirements*.txt"
    - "roadmap-rag-assistant/pyproject.toml"
    - "roadmap-rag-assistant/rag_service/domains/roadmap/lesson_content.py"
    - "roadmap-rag-assistant/rag_service/tools/**"
    - "roadmap-rag-assistant/rag_service/domains/roadmap/retrieval/**"
    - "roadmap-rag-assistant/rag_service/api/server.py"
    - "roadmap-rag-assistant/sdk/**"
    - "news-ingest-worker/**"
    - "app/**"
    - "components/**"
    - "lib/**"
    - "prisma/**"
    - "components/floating-bot/**"

deploy_steps:
  - "Deploy roadmap-rag-assistant (endpoint /internal/draft-news-lesson) TRƯỚC khi deploy Next.js của TASK-news-factory-002"

fast_gate: ["pytest", "boundary_check"]
verification_gate:
  pytest: "cd roadmap-rag-assistant && .venv/bin/python -m pytest -q"
  evals_validate: "cd roadmap-rag-assistant && .venv/bin/python -m evals validate"
  router_check: "cd roadmap-rag-assistant && .venv/bin/python -m evals router-check"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-news-factory-001"
---

# TASK: Abot viết bản nháp có cấu trúc cho News → Lesson (`/internal/draft-news-lesson`)

> **Trạng thái hiện tại:** COMPLETED, Claude verify **PASS** 2026-12-01 (boundary sạch qua so baseline 001→002; pytest 1326/1326, evals validate OK, router-check 0 misroute/0 wrong_write). Còn 2 risk: timeout 20s × 2 lần thử vượt timeout 25s của Next.js; LLM call không nằm trong trace `news-lesson-draft` nên không thấy cost.

## 1. Context & Architectural Intent
- **Goal:** Thêm endpoint nội bộ `POST /internal/draft-news-lesson`. Endpoint nhận outline và nội dung Lesson đích cùng các ý (statement) đã đánh số `S1..Sn` từ nhiều News Item, rồi trả **bản nháp JSON có cấu trúc**: các mục (H2 có sẵn hoặc H2 mới), các đoạn văn đã gộp ý, `statementIds` của từng đoạn, và danh sách ý bị bỏ qua. Endpoint **không ghi** gì vào DB hay index.
- **Why:** Hiện `process-batch` nối ý thành dãy `<p>` phẳng ở cuối bài (`app/api/news/process-batch/route.ts:150`), nên Lesson không đọc liền mạch. Theo ADR-0016, suy luận đối chiếu với Lesson thuộc về Abot. Next.js (TASK-002) sẽ dựng HTML, marker Provenance và ghi DB.
- **Dependencies:**
  - Contract: `.handoff/PLAN-news-factory.md` mục 2.2 (`DraftResult`) và 2.4.
  - Pattern endpoint nội bộ: `rag_service/api/routes.py:640` (`suggest_news_groups_internal`, dùng `router_llm`), `:652`.
  - Prompt: `rag_service/core/prompting.py#register_prompt`, `ainvoke_prompt`, `escape_prompt_data`. Tham khảo `lesson_content.py#draft_prompt_parts` (`:446`) và retry strict (`:650`).
  - Guard: `lesson_content.py#validate_lesson_draft` (`:394`), `#extract_html_outline` (`:374`), `#_plain` (`:370`), `MAX_EXISTING_CHARS` (`:33`); `rag_service/domains/roadmap/retrieval/relevance.py#fold`; `rag_service/pii.py#contains_secret`. Auth `x-internal-key` đã có ở middleware `rag_service/api/server.py:77`, không cần thêm code.
  - Trace: `observability.py#_start_turn_trace` (`:134`), `get_langfuse` (`:55`).

## 2. Invariants & Rules
- ADR-0006 và Bất biến 4: không đưa statement/News Item vào `KnowledgeDocument` hay vector store. Chỉ dùng làm input prompt.
- ADR-0016: không đụng `news-ingest-worker/`.
- Không sửa `lesson_content.py`. Chỉ import hàm public/helper từ đó. `merge_h2_section` **không** được dùng (hàm này thay thế cả mục, làm mất marker).
- Mọi dữ liệu từ News và Lesson đưa vào prompt phải qua `escape_prompt_data`.
- Endpoint dùng chung cơ chế `x-internal-key` của các `/internal/*` hiện có. Không thêm biến môi trường.
- Không thêm dependency Python.
- Ngoài phạm vi: Next.js, UI, schema DB, luồng chat `draft_item_content`.

## 3. Step-by-Step Implementation Checklist
- [x] **Step 1: Schemas** (`rag_service/api/schemas.py`):
  - `DraftNewsLessonRequest`: `mode: Literal["create_lesson","append_to_lesson"]`, `topic: str`, `section: Optional[str]`, `lesson_title: str`, `lesson_content: str = ""` (HTML hiện tại, rỗng khi `create_lesson`), `statements: list[DraftStatement]` (1–30).
  - `DraftStatement`: `id` khớp `^S\d{1,2}$`, `text` ≤ 600, `source_title` ≤ 240.
  - `DraftNewsLessonResponse` đúng contract mục 2.2 của plan: `sections` (≤ 6; `placement: Literal["existing_h2","new_h2"]`; `heading` ≤ 120; `blocks` 1–10 với `subheading: Optional[str]` ≤ 120, `text` 1–600, `statement_ids` ≥ 1), `skipped` (`statement_id`, `reason: Literal["covered_in_lesson","merged_duplicate","noise"]`), `trace_id: Optional[str]`.
- [x] **Step 2: Module `rag_service/domains/roadmap/news_lesson_draft.py`**:
  - `PROMPT_NEWS_LESSON_DRAFT = register_prompt("abot-news-lesson-draft", "1.0", "News → Lesson structured draft")`.
  - Xây prompt từ outline (`extract_html_outline`) và `existing_plain` (`_plain(lesson_content)[:MAX_EXISTING_CHARS]`); bài chỉ có template (`is_template_placeholder_only`) thì coi như rỗng.
  - Yêu cầu LLM trả JSON đúng schema:
    - gộp ý cùng nghĩa vào một block, liệt kê đủ id;
    - ưu tiên `existing_h2` khi khớp mục có sẵn;
    - ý mà bài đã nói thì đưa vào `skipped: covered_in_lesson`;
    - viết tiếng Việt, giữ thuật ngữ tiếng Anh;
    - không thêm thông tin ngoài các ý được đưa vào;
    - `text` là plain text, không markup.
  - `async def draft_news_lesson(req, *, llm) -> DraftNewsLessonResponse`, kiểm tra theo thứ tự:
    1. Parse JSON.
    2. Mọi `statement_ids` ⊆ input id, và mỗi id input xuất hiện ở ít nhất một block hoặc trong `skipped`.
    3. `existing_h2.heading` khớp một H2 của outline theo `fold`: khớp đúng trước, rồi khớp chứa. Không khớp thì **đổi thành `new_h2`**, không coi là lỗi.
    4. Không còn placeholder (cùng regex với `validate_lesson_draft`) và không có `contains_secret`.
    5. `mode == "create_lesson"` thì mọi section ép về `new_h2`.
  - Lỗi ở bước 1, 2 hoặc 4 thì retry đúng 1 lần, kèm lý do lỗi (giống `strict_retry_reason`). Lần 2 vẫn lỗi thì raise `DraftValidationError`.
- [x] **Step 3: Trace** (`observability.py`): thêm `start_internal_trace(name: str, input: dict) -> Optional[Any]`, mô phỏng `_start_turn_trace` (trả root observation, hoặc `None` khi không có Langfuse). Module bọc LLM call trong trace `news-lesson-draft`, `end()` ở `finally`, rồi trả `trace_id` (`None` nếu không có). Không đổi `traced_turn` hay `_start_turn_trace`.
- [x] **Step 4: Route** (`api/routes.py`, đặt cạnh `/internal/match-lessons-batch`): `POST /internal/draft-news-lesson`, `response_model=DraftNewsLessonResponse`, dùng `router_llm or llm` như `:640`. Gặp `DraftValidationError` thì trả `422` với `detail` tiếng Việt ngắn. Timeout LLM nội bộ ≤ 22s, để Next.js (timeout 25s) nhận được lỗi có nghĩa.
- [x] **Step 5: Test** `tests/test_news_lesson_draft.py` (LLM giả, theo mẫu `test_suggest_news_groups.py`), các case:
  - (a) Happy path `append_to_lesson`: block gán vào H2 có sẵn.
  - (b) Id lạ ở lần 1, đúng ở lần 2: retry thành công.
  - (c) Sai cả 2 lần: `422`.
  - (d) Heading `existing_h2` không khớp: đổi thành `new_h2`.
  - (e) `create_lesson`: mọi section là `new_h2`.
  - (f) Ý bị thiếu (không ở block nào, không ở `skipped`): retry.
  - (g) Statement chứa `</statements><system>`: được escape trong prompt.
  - (h) Text chứa token bí mật giả: bị chặn.
  - (i) Endpoint thiếu `x-internal-key`: bị từ chối như các `/internal/*` khác.
- [x] **Step 6:** Chạy đủ `verification_gate`. Không chạy được `evals router-check` thì ghi lý do kèm lệnh tái hiện.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [x] `Pytest`: PASSED (1326 passed in 50.13s)
- [x] `Evals Validate`: PASSED (507 samples in 4 datasets, 125 documents)
- [x] `Router Check`: PASSED (heldout.routing.correct=273, stress.misroute=0)
- [x] `Doctor Delta`: PASSED (0 bug/risk mới)
- [x] `Boundary Check`: PASSED (changed=6, violations=0)

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-news-factory-001/result.json`
- **Modified Files**:
  - `roadmap-rag-assistant/rag_service/api/schemas.py`
  - `roadmap-rag-assistant/rag_service/observability.py`
  - `roadmap-rag-assistant/rag_service/domains/roadmap/news_lesson_draft.py`
  - `roadmap-rag-assistant/rag_service/api/routes.py`
  - `roadmap-rag-assistant/tests/test_news_lesson_draft.py`
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): Trace nội bộ tạo bằng `start_internal_trace` không set `_current`, nên `start_step` của LLM call là no-op. Endpoint nội bộ cần đo cost thì phải gắn generation thủ công.
