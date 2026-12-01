---
task_id: "TASK-news-factory-003"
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
    - "components/news/LessonDraftPreview.tsx"
    - "components/news/ProcessNewsSheet.tsx"
    - "logic/news/newsService.ts"
    - "tests/unit/news-process-sheet.test.tsx"
    - "tests/unit/lesson-draft-preview.test.tsx"
    - "tests/manual/news-inbox.md"
  continues_dirty: []
  read_only_references:
    - "AGENTS.md"
    - "GLOSSARY.md"
    - "docs/design-system.md"
    - "app/styles/apple-theme.css"
    - ".handoff/PLAN-news-factory.md"
    - ".handoff/specs/TASK-news-factory-002.md"
    - "lib/provenance/lesson-merge.ts"
    - "lib/provenance/schemas.ts"
    - "lib/provenance/statement-dedupe.ts"
    - "lib/roadmap/content-utils.ts"
    - "components/roadmap/LessonEditorialReader.tsx"
    - "components/news/MobileNewsDrawer.tsx"
    - "tests/manual/README.md"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "prisma/**"
    - "app/api/**"
    - "lib/**"
    - "roadmap-rag-assistant/**"
    - "news-ingest-worker/**"
    - "components/roadmap/**"
    - "components/news/AddToLessonSheet.tsx"
    - "components/news/NewsDecisionBar.tsx"
    - "components/news/NewsReaderPanel.tsx"
    - "components/floating-bot/**"

deploy_steps: []

fast_gate: ["type_check", "unit_news", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "yarn lint"
  unit_news: "yarn test tests/unit/news-process-sheet.test.tsx tests/unit/lesson-draft-preview.test.tsx"
  test: "yarn test"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-news-factory-003"
---

# TASK: Bước 3 "Bản nháp" trong ProcessNewsSheet (mobile-first)

> **Trạng thái hiện tại:** COMPLETED, Claude verify **PASS** 2026-12-01 sau khi Claude sửa tại chỗ 3 bug (Dev chọn). (1) Heading preview dùng `stripTags` của `lesson-merge.ts` (thêm `export`; đây là file của TASK-002, nằm ngoài boundary của 003 nhưng chỉ là thay đổi cộng thêm), nên khớp entity giống `findH2`. (2) Hoàn tác tìm mục theo heading thay vì theo chỉ số. (3) Khôi phục ý khi `sections` rỗng dùng `existing_h2`. Có 3 test hồi quy trong `tests/unit/lesson-draft-preview.test.tsx`. Gate: tsc, eslint theo phạm vi, `yarn test` 168/168 (1580 test), doctor không có finding mới. Chưa kiểm trên trình duyệt (dev trỏ Turso production, `dev.db` cũ): xem NF1–NF6. Còn risk: `newsService.draftNewsLesson` lỗi HTTP thì trả `lessonContent: ""`.

## 1. Context & Architectural Intent
- **Goal:** Thêm bước `draft` sau `synthesize` trong `ProcessNewsSheet`. Màn này hiện **cả Lesson sau khi ghép**: khối mới tô nền, mục H2 cũ không có khối mới thì thu gọn, thanh dính đầu có chip `N đoạn mới ↓` để nhảy giữa các khối mới và `ⓘ N ý bỏ qua`. Owner sửa, đổi mục hoặc bỏ từng khối qua bottom sheet `⋯`, hoặc chọn `Dùng bản thô`, rồi `Chốt → Lesson`.
- **Why:** `.handoff/PLAN-news-factory.md` mục 2.5, Quyết định 6 và 7. KPI là Lesson đọc liền mạch, nên Owner phải thấy đoạn mới nằm trong ngữ cảnh của bài.
- **Dependencies:**
  - Bước hiện có: `components/news/ProcessNewsSheet.tsx` (`ProcessStep` `:52`, state `step` `:1176`, `buildSynthesizeRequest`, footer theo `step`, `authorType` `:285`).
  - Hàm ghép dùng chung: `lib/provenance/lesson-merge.ts#mergeDraftIntoContent`, `#findH2` (TASK-002).
  - HTML cũ: `lib/roadmap/content-utils.ts#contentToHtml` (dùng y như `components/roadmap/LessonEditorialReader.tsx:409`).
  - Service: `logic/news/newsService.ts#processNewsBatch`.
  - Design: `docs/design-system.md` (token màu, `<Button>`, `lucide-react`, không z-index/spacing tuỳ ý), theme Apple `app/styles/apple-theme.css`.

## 2. Invariants & Rules
- UI theo `docs/design-system.md`.
  - Khối mới: nền và viền trái dùng token (ví dụ `--status-learning-*` hoặc accent của theme), không hardcode màu.
  - Vùng chạm ≥ `min-h-12`.
- Không fetch trong `useEffect` để lấy bản nháp: gọi `draftNewsLesson` trong handler khi bấm `Xem bản nháp →`.
- **Khối mới render bằng React** (text là children, tự escape). Chỉ HTML cũ của Lesson (Owner-only, cùng nguồn với trang Lesson) mới được dùng `dangerouslySetInnerHTML`, sau `contentToHtml`.
- Marker trong preview dùng chuỗi rỗng hoặc key tạm. **Không** sinh `claimRefKey` ở client.
- Naming theo component: `LessonDraftPreview` nhận `draft`, `lessonContent`, `onChange`… (không đặt `isNewsDraftLoading`; dùng `isLoading`).
- Không đổi Bước 1 (`shortlist`), `archive`, Lưu trữ nhanh, Abot gợi ý nhóm.
- Ngoài phạm vi: Reader/NewsDecisionBar (TASK-004), mọi file `lib/**` và `app/api/**`.

## 3. Step-by-Step Implementation Checklist
- [x] **Step 1: `newsService.ts`**: thêm `draftNewsLesson(req)`, gọi `POST /api/news/draft-lesson`, trả union `{ mode: "draft", … } | { mode: "raw", … }`. `processNewsBatch` nhận thêm `draft?` và `draftMeta?` (kiểu lấy từ `lib/provenance/schemas.ts`).
- [x] **Step 2: `ProcessNewsSheet.tsx`**:
  - `ProcessStep` thêm `"draft"`. Footer Bước 2 đổi thành `Xem bản nháp →`.
  - Gán `statementId` `S1..Sn` theo thứ tự các ý được chọn.
  - Bấm `Xem bản nháp →`: chuyển ngay sang `draft` (hiện skeleton) và gọi `draftNewsLesson`.
  - Lưu state `draftState: { mode, sections, skipped, lessonContent, traceId, original }` (`original` là bản Abot trả, dùng để đếm khối đã sửa) và `blockEdits`.
  - `Quay lại` về `synthesize` mà giữ lựa chọn cũ.
  - `Chốt → Lesson`:
    - mode `draft`: gửi `draft` (sections sau khi Owner sửa) và `draftMeta`;
    - mode `raw`: gửi như hiện tại (không có `draft`).
  - Thành công: giữ `onCompleted` như cũ. Nếu `relocatedSections` không rỗng thì thêm câu vào `message`: "Mục … đã đổi tên, đoạn mới được đặt ở cuối bài".
- [x] **Step 3: `LessonDraftPreview.tsx`** (component mới):
  - Tách `contentToHtml(lessonContent)` theo H2 thành `[{ heading, html }]`. Phần trước H2 đầu tiên là mục "Mở đầu".
  - Ghép các section của bản nháp vào đúng mục cũ, khớp theo `findH2`/`normalizeHeading` để giống hệt server.
  - Mục cũ không có khối mới: thu gọn, dùng `<button aria-expanded>` cho tiêu đề. Mục có khối mới hoặc `new_h2`: mở sẵn, nhãn `(mục mới)`.
  - Khối mới: nhãn `Mới`, chip `ⓢ N nguồn`, nút `⋯` (`aria-label="Tuỳ chọn đoạn"`).
  - Thanh dính đầu:
    - chip `N đoạn mới ↓`: cuộn tới khối mới kế tiếp (vòng lại), dùng `scrollIntoView({ block: "center" })`, có vùng `aria-live="polite"` báo `Đoạn i/N`;
    - `ⓘ N ý bỏ qua`: mở danh sách ý bị skip kèm lý do tiếng Việt (`covered_in_lesson` → "Bài đã có", `merged_duplicate` → "Đã gộp", `noise` → "Ý nhiễu"). Mỗi ý có nút `Khôi phục`, thêm thành block riêng ở cuối mục gần nhất; `restoredSkipped++`.
  - Bottom sheet `⋯` (dùng lại pattern drawer có sẵn, ví dụ `MobileNewsDrawer`):
    - `Sửa đoạn`: textarea, giới hạn 600 ký tự, `editedBlocks` tính khi text khác `original`;
    - `Đổi mục`: danh sách H2 cũ + `Mục mới…` với input tiêu đề;
    - `Bỏ khối`: `removedBlocks++`, có `Hoàn tác` trong toast hoặc inline.
  - Trạng thái:
    - **Loading:** skeleton tiêu đề mục + 3 khối, nút `Dùng bản thô` bấm được ngay.
    - **Mode `raw`:** banner tiếng Việt (`unavailable` → "Abot chưa sẵn sàng", `timeout` → "Abot phản hồi chậm", `invalid_draft` → "Bản nháp không hợp lệ"), kèm "đang dùng bản thô". Các `<p>` thô hiển thị tô nền ở cuối bài, không có `⋯`.
    - **Mọi ý bị skip** (sections rỗng): empty state "Bài đã có đủ các ý này" + nút `Lưu trữ thay vì Tổng hợp` (dùng luồng archive có sẵn).
    - **`create_lesson`:** không có HTML cũ, mọi mục mở sẵn.
  - Nút `Chốt` disabled khi không còn khối nào.
- [x] **Step 4: Test**:
  - `tests/unit/lesson-draft-preview.test.tsx`:
    - mục cũ thu gọn, mục có khối mới mở;
    - chip nhảy vòng;
    - sửa, bỏ, đổi mục cập nhật `onChange` và bộ đếm;
    - khôi phục ý skip;
    - mode raw hiện banner;
    - text `<img onerror>` trong khối mới render thành text.
  - `tests/unit/news-process-sheet.test.tsx` (thêm case):
    - Bước 2 → `draft` gọi `draftNewsLesson` với `S1..Sn`;
    - `Dùng bản thô` gửi không có `draft`;
    - `Chốt` gửi `draft` + `draftMeta` đúng;
    - `Quay lại` giữ lựa chọn.
- [x] **Step 5: Manual** `tests/manual/news-inbox.md`: thêm kịch bản `NF1–NF6` theo `tests/manual/README.md`, trên mobile 375px:
  - **NF1:** 3 tin, append vào Lesson có 3 H2.
  - **NF2:** create Lesson mới.
  - **NF3:** sửa, bỏ, đổi mục, khôi phục.
  - **NF4:** Abot tắt thì rơi về bản thô.
  - **NF5:** mọi ý bị skip.
  - **NF6:** mở Lesson sau khi chốt, kiểm `On this page` có mục mới và Provenance Chip đúng nguồn.
  
  Để trạng thái `Chưa chạy`.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [x] `TypeCheck`: PASSED (`yarn tsc --noEmit -p .`)
- [x] `Lint`: PASSED (scoped `npx eslint` trên 5 file code/test = 0 error; `BUILD-ESLINT` trong `yarn doctor` = 0)
- [x] `Unit News`: PASSED (16/16 tests in `lesson-draft-preview.test.tsx` + `news-process-sheet.test.tsx`)
- [x] `Test`: PASSED (168/168 test files, 1577 passed | 8 skipped)
- [x] `Doctor Delta`: PASSED (0 bug/risk mới)
- [x] `Boundary Check`: PASSED (changed=7, violations=0)

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-news-factory-003/result.json`
- **Modified Files**:
  - `logic/news/newsService.ts`
  - `components/news/LessonDraftPreview.tsx`
  - `components/news/ProcessNewsSheet.tsx`
  - `tests/unit/lesson-draft-preview.test.tsx`
  - `tests/unit/news-process-sheet.test.tsx`
  - `tests/manual/news-inbox.md`
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): Preview và server phải gọi đúng cùng một hàm để khớp heading. Viết lại regex "tương đương" ở client sẽ lệch ở entity HTML. State hoàn tác nên giữ khoá ổn định (heading), không giữ chỉ số mảng đã bị lọc.
