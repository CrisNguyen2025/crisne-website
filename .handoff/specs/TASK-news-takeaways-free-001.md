---
task_id: "TASK-news-takeaways-free-001"
branch: "feat/news-takeaways-free"
version: "3.0.0"
type: "implement"
priority: "P2"
status: "COMPLETED"
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 2

boundaries:
  allowed_to_modify:
    - "news-ingest-worker/news_worker/summarizer.py"
    - "news-ingest-worker/news_worker/schemas.py"
    - "news-ingest-worker/tests/test_payloads.py"
    - "news-ingest-worker/tests/test_summarizer*.py"
    - "lib/news/schemas.ts"
    - "tests/unit/news-schemas.test.ts"
    - "lib/provenance/statement-dedupe.ts"
    - "components/news/LessonIntegrationFields.tsx"
    - "roadmap-rag-assistant/rag_service/api/schemas.py"
  continues_dirty: []
  read_only_references:
    - "components/news/AddToLessonSheet.tsx"
    - "components/news/NewsReaderPanel.tsx"
    - "lib/provenance/schemas.ts"
    - "roadmap-rag-assistant/rag_service/domains/roadmap/linking_advisor.py"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "prisma/**"
    - "app/icon.png"
    - "public/**"

deploy_steps:
  - "Deploy lại news-ingest-worker (prompt và MAX_TAKEAWAYS đổi) và roadmap-rag-assistant (schema request nới lên 20). Bài cũ giữ nguyên số ý, chỉ bài tóm tắt mới áp dụng."

fast_gate: ["type_check", "worker_test", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "yarn lint"
  test_schemas: "yarn test tests/unit/news-schemas.test.ts tests/unit/statement-dedupe.test.ts"
  test: "yarn test"
  worker_test: "cd news-ingest-worker && .venv/bin/python -m pytest -q"
  rag_test: "cd roadmap-rag-assistant && .venv/bin/python -m pytest -q"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-news-takeaways-free-001"
---

# TASK: Ý chính (takeaways) của News không giới hạn cứng, vẫn gọn

> **Trạng thái hiện tại** (cập nhật mỗi khi dừng): COMPLETED, Claude verify PASS 2026-12-01 trong worktree `../crisne-website-wt-news-takeaways` (nhánh dựng trên `origin/main` `b3c3666`). Chờ Dev commit; sau merge cần deploy lại worker và Abot (`deploy_steps`).

## 1. Context & Architectural Intent
- **Goal**: Bỏ con số "tối đa 10 ý" khỏi prompt tóm tắt News. Số ý chính do lượng thông tin thật của bài quyết định. Giữ một trần an toàn 20 ý ở code, không nhắc trong prompt, chỉ để chặn khi model trả về quá nhiều.
- **Why**: Owner muốn ý chính tự do theo nội dung. Hiện prompt gợi ý "1-3 ý cho tin ngắn, tối đa 10 ý", dữ liệu thật dồn ở 5–7 ý. Chống lan man phải đến từ tiêu chí chất lượng của mỗi ý, không từ con số.
- **Dependencies**:
  - Prompt: `news-ingest-worker/news_worker/summarizer.py#SYSTEM_PROMPT` (mục `takeaways`, quanh dòng 48–53).
  - Trần worker: `news-ingest-worker/news_worker/schemas.py#MAX_TAKEAWAYS` và `NewsSummaryOutput.normalize_takeaways` (đã dedupe gần trùng và cắt `cleaned[:MAX_TAKEAWAYS]`, nên vượt trần không làm job lỗi).
  - Zod nhận payload từ worker: `lib/news/schemas.ts#NewsSummaryOutputSchema` (`takeaways ... .max(10)`, có comment giữ đồng bộ với `MAX_TAKEAWAYS`).
  - Đưa vào Lesson: `components/news/LessonIntegrationFields.tsx#MAX_STATEMENTS_PER_SOURCE` và `lib/provenance/statement-dedupe.ts#buildRawDrafts` (tham số `maxPerSource = 10`).
  - Abot nhận takeaways: `roadmap-rag-assistant/rag_service/api/schemas.py` — `MatchLessonsRequest` (15), `SuggestNewsGroupItemInput` (10), `MatchLessonsBatchItemInput` (15).

## 2. Invariants & Rules
- Một trần duy nhất là **20** ở mọi chỗ liệt kê trên. Worker cắt im lặng về 20; zod và schema Abot chấp nhận tới 20 để payload hợp lệ của worker không bao giờ bị 422/400.
- Prompt **không** được chứa con số trần (không viết "tối đa 20", không "1-3 ý", không gợi ý khoảng số). Giữ nguyên mọi quy tắc văn phong, lọc nhiễu, K-Hub, bọc keyword `**...**` đang có.
- Tiêu chí chống lan man thay cho con số (viết vào mục `takeaways` của prompt, tiếng Việt, giọng như phần còn lại):
  - Mỗi ý phải mang ít nhất một thông tin cụ thể (sự kiện, cơ chế, số liệu, API/CLI, đánh đổi, thay đổi phiên bản) chưa có trong `tldr` hay ý khác.
  - Liệt kê hết các ý đạt tiêu chí trên rồi dừng; hai ý nói cùng một điều thì gộp.
  - Không tách một ý thành nhiều ý nhỏ để kéo dài danh sách; không thêm ý bối cảnh, nhận xét chung, lời khuyên tự suy.
  - Bài ngắn hoặc phần lớn là nhiễu vẫn chỉ ra 1-2 ý (quy tắc ở mục K-Hub giữ nguyên).
- Không đổi `MAX_STATEMENTS_PER_BATCH` (30) ở `lib/provenance/schemas.ts`, không đổi `MAX_TAKEAWAY_CHARS` (240), không đổi các phép cắt `[:3]`/`[:6]` trong `linking_advisor.py` (chúng chọn keyword cho matching, không phải hiển thị).
- Ngoài phạm vi: UI hiển thị (`NewsReaderPanel` đã render toàn bộ danh sách), chạy lại tóm tắt cho bài cũ, Cris AI.

## 3. Step-by-Step Implementation Checklist
- [x] **Step 1**: `news-ingest-worker/news_worker/summarizer.py` — sửa mục `takeaways` trong `SYSTEM_PROMPT`: bỏ câu "Số ý tuỳ theo lượng nội dung... tối đa 10 ý", thay bằng tiêu chí ở mục 2. Giữ dòng "Không độn ý cho đủ số, không lặp lại tldr..." và quy tắc keyword.
- [x] **Step 2**: `news-ingest-worker/news_worker/schemas.py` — `MAX_TAKEAWAYS = 20`.
- [x] **Step 3**: `news-ingest-worker/tests/test_payloads.py` — đổi `test_takeaways_accept_up_to_ten_and_clip_the_rest` thành bản cho 20 (22 ý đầu vào → giữ 20). Thêm một test kiểm prompt không còn chứa "tối đa 10" và không chứa cụm "1-3 ý" (đặt trong file test hiện có của worker hoặc tạo `tests/test_summarizer_prompt.py`).
- [x] **Step 4**: `lib/news/schemas.ts` — `takeaways ... .max(20)`, giữ comment đồng bộ. `tests/unit/news-schemas.test.ts` — đổi test sang 20 nhận / 21 từ chối, đổi tên `it(...)` tương ứng.
- [x] **Step 5**: `components/news/LessonIntegrationFields.tsx` — `MAX_STATEMENTS_PER_SOURCE = 20`; `lib/provenance/statement-dedupe.ts#buildRawDrafts` — mặc định `maxPerSource = 20`.
- [x] **Step 6**: `roadmap-rag-assistant/rag_service/api/schemas.py` — `takeaways` của `MatchLessonsRequest`, `SuggestNewsGroupItemInput`, `MatchLessonsBatchItemInput` đều `max_length=20`.
- [x] **Step 7**: Chạy toàn bộ `verification_gate`, điền mục 4, ghi `result.json`.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [x] `TypeCheck`: PASSED (`yarn tsc --noEmit -p .` — 0 errors)
- [x] `Lint`: PASSED (`yarn eslint` trên 4 file TS/TSX thay đổi & `doctor` `BUILD-ESLINT` — 0 errors, 0 warnings; `yarn lint` toàn repo có 44 lỗi có sẵn ngoài phạm vi tại `tests/e2e/**`, `tests/unit/m1-*`, `tests/unit/m2-*`, `tests/unit/verify-all-streaming-behaviors.test.tsx`, đúng quy ước `verify-ci`)
- [x] `Test schemas`: PASSED (2 files, 9 passed)
- [x] `Test`: PASSED (Node v22.22.2: 167 files, 1578 passed, 8 skipped)
- [x] `Worker test`: PASSED (68 passed)
- [x] `RAG test`: PASSED (1326 passed)
- [x] `Intel Status`: PASSED (358 ref map + 89 ref docs khớp code)
- [x] `Doctor delta`: PASSED (0 bug/risk mới)
- [x] `Boundary Check`: PASSED (`changed=10 violations=0`)

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-news-takeaways-free-001/result.json`
- **Modified Files**:
  - `news-ingest-worker/news_worker/summarizer.py`
  - `news-ingest-worker/news_worker/schemas.py`
  - `news-ingest-worker/tests/test_payloads.py`
  - `news-ingest-worker/tests/test_summarizer.py`
  - `lib/news/schemas.ts`
  - `tests/unit/news-schemas.test.ts`
  - `components/news/LessonIntegrationFields.tsx`
  - `lib/provenance/statement-dedupe.ts`
  - `roadmap-rag-assistant/rag_service/api/schemas.py`
- **Bài học** (Claude verify PASS): (1) Không giao Executor trong working tree chính khi Dev hoặc phiên khác đang thao tác git trên `main`, dùng worktree riêng. (2) Worktree mới cần `yarn install` với Node 22 và symlink `.venv` của 2 service Python để chạy gate. (3) `yarn lint` toàn repo có 44 lỗi sẵn trên `origin/main` `b3c3666`, gate lint nên tính theo file đổi.
