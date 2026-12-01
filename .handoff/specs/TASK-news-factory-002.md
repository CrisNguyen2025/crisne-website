---
task_id: "TASK-news-factory-002"
branch: "feat/news-factory"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "COMPLETED"
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 2

boundaries:
  allowed_to_modify:
    - "lib/provenance/lesson-merge.ts"
    - "lib/provenance/lesson-draft.ts"
    - "lib/provenance/schemas.ts"
    - "app/api/news/draft-lesson/route.ts"
    - "app/api/news/process-batch/route.ts"
    - "lib/ai/langfuse.ts"
    - "tests/unit/lesson-merge.test.ts"
    - "tests/route/news-draft-lesson-route.test.ts"
    - "tests/route/news-process-batch-route.test.ts"
  continues_dirty: []
  read_only_references:
    - "AGENTS.md"
    - "GLOSSARY.md"
    - ".handoff/PLAN-news-factory.md"
    - ".handoff/specs/TASK-news-factory-001.md"
    - "docs/adr/0002-roadmap-assistant-access-via-proxy.md"
    - "docs/adr/0003-langfuse-owns-feedback.md"
    - "docs/adr/0017-owner-only-statement-provenance.md"
    - "lib/provenance/markers.ts"
    - "lib/provenance/match-lessons.ts"
    - "lib/provenance/integrate.ts"
    - "lib/roadmap/create-lesson.ts"
    - "lib/roadmap/content-utils.ts"
    - "lib/roadmap/rag-reindex.ts"
    - "lib/auth/write-access.ts"
    - "app/api/news/match-batch/route.ts"
    - "roadmap-rag-assistant/rag_service/api/schemas.py"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "prisma/**"
    - "components/**"
    - "logic/**"
    - "app/api/news/[id]/**"
    - "app/api/chat/**"
    - "lib/provenance/markers.ts"
    - "roadmap-rag-assistant/**"
    - "news-ingest-worker/**"
    - "components/floating-bot/**"

deploy_steps:
  - "Deploy roadmap-rag-assistant của TASK-news-factory-001 trước hoặc cùng lúc. Nếu chưa, route draft-lesson tự trả mode raw (không lỗi)."

fast_gate: ["type_check", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "yarn lint"
  test: "yarn test"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-news-factory-002"
---

# TASK: Next.js nhận bản nháp, chèn vào đúng mục H2 và ghi Provenance

> **Trạng thái hiện tại:** COMPLETED, Claude verify **PASS** 2026-12-01 (boundary sạch qua so baseline 002→003; tsc, eslint theo phạm vi, `yarn test` 168/168, doctor không có finding mới). `yarn lint` toàn repo fail vì lỗi có sẵn ở `tests/e2e/**`, `tests/load/**` (HEAD `ce4f549`, 2026-12-01, `yarn lint`), không thuộc batch. Executor quên đổi `status` và dòng này; Claude đã sửa.

## 1. Context & Architectural Intent
- **Goal:**
  - (1) Thêm `POST /api/news/draft-lesson` làm proxy Owner-only tới Abot `/internal/draft-news-lesson`. Khi Abot lỗi hoặc chưa deploy, route trả `mode: "raw"`.
  - (2) `POST /api/news/process-batch` nhận thêm `draft` tuỳ chọn. Server dựng HTML và marker, rồi **chèn vào cuối đúng mục H2** của Lesson mà không xoá nội dung cũ.
  - (3) Ghi score Langfuse `news_draft_edit_ratio`.
- **Why:** Mục 2.2, 2.3, 2.6 của `.handoff/PLAN-news-factory.md`. KPI là Lesson đọc liền mạch.
- **Dependencies:**
  - Ghi hiện tại: `app/api/news/process-batch/route.ts` (`prisma.$transaction` trong `POST`, nối cuối `:150`, `notifyRoadmapChanged` sau transaction).
  - Marker: `lib/provenance/markers.ts#createClaimRefKey`, `#buildProvenanceMarker`, `#escapeHtml`, `#buildStatementsHtml`.
  - Pattern gọi Abot: `lib/provenance/match-lessons.ts:142` (`fetch` + `x-internal-key` + `AbortSignal.timeout` + Zod upstream), env đọc ở `app/api/news/match-batch/route.ts:76` (`RAG_SERVICE_URL`, `RAG_INTERNAL_KEY`).
  - Auth: `lib/auth/write-access.ts#requireWriteAccess`.
  - Score: `lib/ai/langfuse.ts#createFeedbackScore` (`:90`). Chỉ mô phỏng cách gọi, không sửa hàm này.
  - Flow: `FLOW_NEWS_ADD_TO_LESSON`.

## 2. Invariants & Rules
- Bất biến 0, 2, 5 (`PLAN-knowledge-acquisition.md` mục 3):
  - `claimRefKey` chỉ sinh ở server, lúc chốt.
  - Marker rỗng text.
  - Không xoá hay thay thế nội dung cũ của Lesson. Không bao giờ dùng logic kiểu `merge_h2_section`.
- `lesson-merge.ts` phải là **hàm thuần, không import gì server-only**, vì TASK-003 dùng chung ở client.
- Không có `draft` thì `process-batch` phải chạy **y hệt hiện tại**: các test có sẵn trong `tests/route/news-process-batch-route.test.ts` giữ nguyên và phải xanh.
- `lib/ai/langfuse.ts`: chỉ **thêm** hàm mới. Không đổi `createFeedbackScore`, `addToReviewQueue`, `deleteFeedbackScore` hay luồng 👍/👎 của Cris AI (`AGENTS.md` mục Phạm vi).
- Không thêm biến môi trường hay dependency. Không đổi schema.
- Ngoài phạm vi: UI (`components/**`, `logic/**`), route `/api/news/[id]/integrate` (TASK-004 gỡ).

## 3. Step-by-Step Implementation Checklist
- [x] **Step 1: `lib/provenance/lesson-merge.ts`** (hàm thuần):
  - `normalizeHeading(text)`: NFD, bỏ dấu, lowercase, gộp khoảng trắng. Mô phỏng `fold` bên Python.
  - `findH2(html, heading)`: regex `<h2(\s[^>]*)?>…</h2>` (có attribute), so text đã bỏ tag. Khớp đúng trước, rồi khớp chứa, lấy H2 **đầu tiên**.
  - `insertIntoH2Section(html, heading, sectionHtml)`: chèn ngay trước H2 kế tiếp (hoặc cuối chuỗi), trả `{ html, found }`.
  - `ensureHtml(content)`: content không có tag HTML thì tách đoạn giống nhánh plain của `contentToHtml` (`lib/roadmap/content-utils.ts:43`), nhưng **chỉ** tách đoạn, không biến đổi callout hay table.
  - `renderDraftBlocksHtml(blocks, markerFor)`: `subheading` thành `<h3>`; mỗi block thành `<p>{escapeHtml(text)}{markerFor(id)…}</p>`.
  - `mergeDraftIntoContent(existingContent, sections, markerFor)`: trả `{ html, relocatedSections: string[] }`.
    - Section `existing_h2` không tìm thấy H2 thì thêm `<h2>` mới ở cuối và ghi heading vào `relocatedSections`.
    - Section `new_h2` thêm `<h2>{escape(heading)}</h2>` + blocks ở cuối.
  - `markerFor` do caller truyền vào: server truyền `buildProvenanceMarker(key)`, client truyền marker tạm.
  - Nếu cần `escapeHtml` thì copy nội dung hàm vào file này hoặc import từ `markers.ts` (file đó không import server-only; executor tự kiểm trước khi import).
- [x] **Step 2: Schemas** (`lib/provenance/schemas.ts`):
  - `DraftSectionSchema`, `DraftResultSchema` đúng contract mục 2.2 của plan (camelCase: `statementIds`).
  - `DraftLessonRequestSchema`: `mode`, `lessonId` (bắt buộc khi `append_to_lesson`), `roadmapSlug?`/`newTopicTitle?`, `section?`, `title`, `statements: [{ id: /^S\d{1,2}$/, newsItemId, text }]` (1–`MAX_STATEMENTS_PER_BATCH`).
  - Mở rộng `ProcessBatchRequestSchema`:
    - statement có thêm `statementId?`;
    - thêm `draft?: { sections }` và `draftMeta?: { traceId: string|null, totalBlocks, editedBlocks, removedBlocks, restoredSkipped }` (int ≥ 0).
  - `superRefine` khi có `draft`:
    - mọi statement có `statementId` duy nhất;
    - mọi id trong `draft` ⊆ tập `statementId`;
    - `draft.sections` không rỗng.
  - Statement không được `draft` tham chiếu thì **không ghi** (Owner đã bỏ khối).
- [x] **Step 3: `lib/provenance/lesson-draft.ts`**: `fetchNewsLessonDraftFromAbot(payload, config)` theo pattern `match-lessons.ts:142`, timeout `25_000`. Map snake_case sang camelCase, validate bằng `DraftResultSchema`.
- [x] **Step 4: `app/api/news/draft-lesson/route.ts`**:
  1. `requireWriteAccess`, rồi validate.
  2. `append_to_lesson`: đọc Lesson (`content`, `updatedAt`, `title`, `section`, tên Topic). Không thấy thì `404`.
  3. Lấy `source_title` từ `NewsItem` theo `newsItemId`. Một query `findMany`, **không query trong vòng lặp** (doctor `BE-QUERY-IN-LOOP`).
  4. Gọi Abot.
  5. Thành công: `200 { mode: "draft", draft, lessonContent, lessonUpdatedAt }`.
  6. Thiếu env / `404` / `405` / `422` / timeout / 5xx / sai schema: `200 { mode: "raw", reason, lessonContent, lessonUpdatedAt }`. `reason` là enum ngắn (`unavailable` | `invalid_draft` | `timeout`), không lộ lỗi upstream ra client (doctor `BE-ERROR-LEAK`).
  7. Kiểm lại: section `existing_h2` có heading không khớp H2 nào trong `lessonContent` thì đổi thành `new_h2`.
- [x] **Step 5: `process-batch` nhánh `draft`**:
  - Sinh `claimRefKey` cho từng `statementId` được tham chiếu.
  - `create_lesson`: `content = mergeDraftIntoContent("", sections ép new_h2, …).html`.
  - `append_to_lesson`: **đọc lại `content` trong transaction**, rồi `mergeDraftIntoContent(ensureHtml(existing.content), …)`.
  - `KnowledgeProvenance` mỗi statement được dùng một bản ghi. `authorType` lấy từ request như hiện tại. Giữ check `already_integrated`, archive, `linkRelatedLessons`, `notifyRoadmapChanged`.
  - Response thêm `relocatedSections`.
  - Không có `draft` thì giữ nguyên code hiện tại.
- [x] **Step 6: Score** (`lib/ai/langfuse.ts`):
  - Thêm `createDraftEditScore(traceId, value, metadata)`: score name `news_draft_edit_ratio`, `dataType: "NUMERIC"`, id `${traceId}-news-draft-edit`, flush.
  - `process-batch` gọi hàm này trong `after()` khi có `draftMeta.traceId` và `totalBlocks > 0`. `value = (editedBlocks + removedBlocks) / totalBlocks`. Lỗi score không làm hỏng response.
- [x] **Step 7: Test**:
  - `tests/unit/lesson-merge.test.ts`:
    - chèn vào H2 thứ 2/3, marker cũ trong mục đó còn nguyên;
    - H2 có attribute;
    - H2 trùng tên thì lấy mục đầu;
    - không tìm thấy H2 thì `relocatedSections`;
    - content plain text;
    - content rỗng;
    - text `<script>` bị escape;
    - `new_h2` + `subheading`.
  - `tests/route/news-draft-lesson-route.test.ts`:
    - `401` khi không có quyền;
    - `draft` OK;
    - Abot `404`, `422`, timeout, sai schema thì trả `raw`;
    - heading lệch thì đổi thành `new_h2`;
    - `404` Lesson.
  - `tests/route/news-process-batch-route.test.ts` (thêm case, không sửa case cũ):
    - `draft` append chèn đúng mục, số Provenance bằng số id được dùng;
    - id lạ thì `400`;
    - statement không được tham chiếu thì không ghi;
    - score được gọi với `editRatio` đúng;
    - không có `draft` thì như cũ.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [x] `TypeCheck`: PASSED (`yarn tsc --noEmit -p .`)
- [x] `Lint`: PASSED (scoped `npx eslint` trên 9 file của batch 002 = 0 error; `BUILD-ESLINT` trong `yarn doctor` = 0; `yarn lint` toàn repo có lỗi có sẵn ở `.gitnexus/run.cjs` và `tests/e2e/*`)
- [x] `Test`: PASSED (166/167 pass ở `yarn test`, `news-mobile-swipe-drawer.test.tsx` flake do tải song song và pass 14/14 khi chạy riêng; toàn bộ test batch 002 pass 23/23)
- [x] `Doctor Delta`: PASSED (0 bug/risk mới)
- [x] `Boundary Check`: PASSED (changed=10, violations=0)

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-news-factory-002/result.json`
- **Modified Files**:
  - `lib/provenance/lesson-merge.ts`
  - `lib/provenance/schemas.ts`
  - `lib/provenance/lesson-draft.ts`
  - `app/api/news/draft-lesson/route.ts`
  - `lib/ai/langfuse.ts`
  - `app/api/news/process-batch/route.ts`
  - `tests/unit/lesson-merge.test.ts`
  - `tests/route/news-draft-lesson-route.test.ts`
  - `tests/route/news-process-batch-route.test.ts`
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): Gate `lint: yarn lint` toàn repo luôn fail vì lỗi có sẵn. Spec sau nên dùng eslint theo phạm vi file của batch để kết quả PASS/FAIL có nghĩa.
