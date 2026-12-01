---
task_id: "TASK-news-factory-004"
branch: "feat/news-factory"
version: "3.0.0"
type: "implement"
priority: "P2"
status: "COMPLETED"
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 1

boundaries:
  allowed_to_modify:
    - "components/news/NewsDecisionBar.tsx"
    - "components/news/NewsReaderPanel.tsx"
    - "components/news/NewsFeedClient.tsx"
    - "components/news/ProcessNewsSheet.tsx"
    - "components/news/AddToLessonSheet.tsx"
    - "app/api/news/[id]/integrate/route.ts"
    - "logic/news/newsService.ts"
    - "lib/provenance/schemas.ts"
    - "lib/provenance/integrate.ts"
    - "tests/unit/news-add-to-lesson.test.tsx"
    - "tests/route/news-integrate-route.test.ts"
    - "tests/route/phase3-relations-and-provenance.test.ts"
    - "tests/unit/news-decision-bar-shortcut.test.tsx"
    - "tests/unit/news-process-sheet.test.tsx"
    - "tests/unit/news-feed-ui.test.tsx"
    - "tests/manual/news-inbox.md"
    - "tests/manual/knowledge-provenance.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
    - "docs/code-intel/CRIS_WORKSPACE_MAP.md"
  continues_dirty:
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
    - "components/news/ProcessNewsSheet.tsx"
    - "lib/provenance/schemas.ts"
    - "logic/news/newsService.ts"
    - "tests/manual/news-inbox.md"
    - "tests/unit/news-feed-ui.test.tsx"
    - "tests/unit/news-process-sheet.test.tsx"
  read_only_references:
    - "AGENTS.md"
    - "GLOSSARY.md"
    - "docs/design-system.md"
    - ".handoff/PLAN-news-factory.md"
    - ".handoff/PLAN-news-weekly-process.md"
    - ".handoff/specs/TASK-news-factory-003.md"
    - "app/api/news/process-batch/route.ts"
    - "tests/manual/README.md"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "prisma/**"
    - "roadmap-rag-assistant/**"
    - "news-ingest-worker/**"
    - "app/api/news/process-batch/**"
    - "app/api/news/draft-lesson/**"
    - "lib/provenance/lesson-merge.ts"
    - "components/roadmap/**"
    - "components/floating-bot/**"

deploy_steps: []

fast_gate: ["type_check", "unit_news", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "yarn lint"
  unit_news: "yarn test tests/unit/news-decision-bar-shortcut.test.tsx tests/unit/news-process-sheet.test.tsx tests/unit/news-feed-ui.test.tsx"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-news-factory-004"
---

# TASK: Lối tắt 1 tin (nhấn giữ Lưu) + gỡ AddToLessonSheet / integrate route

> **Trạng thái hiện tại:** COMPLETED 2026-12-01. Claude làm tại chỗ (Dev chọn "Làm 004"), không qua Executor. Escalation đã giải quyết: chuyển case `integratePost` trong `tests/route/phase3-relations-and-provenance.test.ts` sang `process-batch`, giữ `create_lesson` như case gốc để mọi assertion còn nguyên. Gate: tsc (sau `yarn next typegen` vì `.next/types/validator.ts` cũ còn trỏ route đã xoá), eslint theo phạm vi, `yarn test` 167/167 file (1575 test), `yarn intel status` OK, doctor không có finding mới. Khác spec: (1) Mục "Mở nguồn gốc" là thẻ `<a>` nhận `externalHref` từ Reader, vì `onOpenExternal` chỉ đánh dấu đã đọc; (2) `ProcessNewsSheet` mở thẳng Bước 2 qua `useLayoutEffect` + `useEffectEvent`, có `eslint-disable` kèm lý do (cùng tiền lệ `components/theme-toggle.tsx:24`); (3) `lib/provenance/integrate.ts` giữ nguyên vì mọi export vẫn được `process-batch`/`archive` dùng. Chưa kiểm trên trình duyệt (dev server 3334 không rõ trỏ DB nào): xem NF7. Lưu ý: `cris-workspace-map.json` có lẫn thay đổi news chưa commit của Dev.

## 1. Context & Architectural Intent
- **Goal:**
  - (1) Trong Reader, **nhấn giữ nút `Lưu / Đã lưu`** của `NewsDecisionBar` mở menu nhỏ gồm `→ Đưa vào Lesson` và `Mở nguồn gốc`. Chọn `→ Đưa vào Lesson` mở `ProcessNewsSheet` với đúng bài đó, vào thẳng Bước 2.
  - (2) Gỡ `AddToLessonSheet.tsx`, `app/api/news/[id]/integrate/route.ts`, `integrateNewsItem` và schema/test chỉ phục vụ chúng. Sau đó chỉ còn một đường ghi là `process-batch`.
  - (3) Đồng bộ `cris-code-intel`.
- **Why:** `.handoff/PLAN-news-factory.md` Quyết định 3, 5, 8, mục 2.5. `AddToLessonSheet` hiện không còn component nào mount.
- **Dependencies:**
  - `components/news/NewsDecisionBar.tsx` (props `:11`, `buildSaveButtonProps` `:59`, component `:119`), mount ở `NewsReaderPanel.tsx:868`.
  - `ProcessNewsSheet` mount ở `NewsFeedClient.tsx:2656` (state `isProcessOpen`, `:2555`). Props `ProcessNewsSheetProps` `:55`.
  - Client cũ: `logic/news/newsService.ts:170` (`/integrate`). Schema `lib/provenance/schemas.ts:23`, `:48`. `lib/provenance/integrate.ts` (executor kiểm phần nào chỉ route `[id]/integrate` dùng; phần `process-batch` còn dùng thì **giữ**).
  - Flow `FLOW_NEWS_ADD_TO_LESSON` trong `cris-workspace-map.json`.

## 2. Invariants & Rules
- Giao diện bottom bar 50/50 và toolbar Reader **không đổi** (Quyết định 1 của `PLAN-news-weekly-process`).
- Nhấn giữ:
  - pointer timer 500ms, huỷ khi di chuyển > 10px hoặc `pointerup`/`pointercancel` trước hạn;
  - cộng `onContextMenu` (`preventDefault`) cho chuột phải và phím Menu/Shift+F10. iOS Safari không phát `contextmenu` khi nhấn giữ, nên **bắt buộc** có timer;
  - kích hoạt nhấn giữ thì **không** chạy `onToggleSave`;
  - nút có `select-none`, `[-webkit-touch-callout:none]`, `aria-haspopup="menu"`, `aria-description="Nhấn giữ để đưa vào Lesson"`;
  - `navigator.vibrate?.(10)` nếu có.
- Menu chỉ hiện khi `isSaved && ingestStatus === "ready" && !archivedAt`. Ngoài điều kiện đó, nhấn giữ không làm gì và nút vẫn hoạt động như cũ.
- Menu: `role="menu"`, item `role="menuitem"`, đóng bằng Esc hoặc chạm ra ngoài, focus về nút. Icon `lucide-react`, vùng chạm ≥ `min-h-12`.
- Xoá code legacy chỉ trong danh sách `allowed_to_modify`. Trước khi xoá, grep lại để chắc không còn import nào (ngoài test sẽ xoá cùng).
- Ngoài phạm vi: logic ghi (`process-batch`, `draft-lesson`, `lesson-merge`), Bước 1/3 của sheet.

## 3. Step-by-Step Implementation Checklist
- [ ] **Step 1: `NewsDecisionBar.tsx`**: thêm prop `onSendToLesson?: (item) => void`. Có prop và đủ điều kiện thì gắn nhấn giữ và `contextmenu` cho nút Lưu, hiện menu neo vào nút. `Mở nguồn gốc` dùng đúng hành vi link nguồn hiện có của Reader (nhận qua prop `onOpenExternal?`).
- [ ] **Step 2: `NewsReaderPanel.tsx`**: truyền `onSendToLesson` và `onOpenExternal` xuống `NewsDecisionBar` (`:868`). `NewsFeedClient.tsx`: handler mở `ProcessNewsSheet` với `initialItemIds=[item.id]`, `initialStep="synthesize"`.
- [ ] **Step 3: `ProcessNewsSheet.tsx`**: thêm prop tuỳ chọn `initialItemIds?: string[]`, `initialStep?: "shortlist" | "synthesize"`. Có hai prop này thì khi mở, chọn sẵn các bài đó và vào Bước 2. `Quay lại` từ Bước 2 về Bước 1 với lựa chọn đó. Đóng sheet thì reset như hiện tại.
- [ ] **Step 4: Gỡ legacy:**
  - xoá `components/news/AddToLessonSheet.tsx`, `app/api/news/[id]/integrate/route.ts`, `tests/unit/news-add-to-lesson.test.tsx`, `tests/route/news-integrate-route.test.ts`;
  - `tests/route/phase3-relations-and-provenance.test.ts` (import `:14`, case `:145`): thay `integratePost` bằng `POST` của `app/api/news/process-batch/route.ts`, gọi `mode: "append_to_lesson"` với 1 source và `relatedLessonIds`. Giữ nguyên các assertion về `KnowledgeRelation`, `provenance-by-lessons` và `match-lessons`; không nới assertion nào;
  - xoá `integrateNewsItem` trong `newsService.ts`;
  - xoá schema/type chỉ route integrate dùng (`lib/provenance/schemas.ts:23`, `:48`);
  - dọn `lib/provenance/integrate.ts` nếu có phần chỉ route đó dùng.
- [ ] **Step 5: Test** `tests/unit/news-decision-bar-shortcut.test.tsx` (dùng fake timers):
  - giữ 500ms thì mở menu, không toggle save;
  - thả trước 500ms thì toggle save như cũ;
  - di chuyển > 10px thì huỷ;
  - `contextmenu` mở menu;
  - bài không đủ điều kiện thì không mở;
  - chọn `→ Đưa vào Lesson` gọi `onSendToLesson`;
  - Esc đóng và trả focus.
  
  `news-process-sheet.test.tsx`: `initialItemIds` + `initialStep` mở ở Bước 2 với đúng bài.
- [ ] **Step 6: Docs & intel:**
  - Cập nhật `FLOW_NEWS_ADD_TO_LESSON` trong `cris-workspace-map.json`: bỏ `AddToLessonSheet` và `/api/news/[id]/integrate`; thêm chặng `POST /api/news/draft-lesson` → Abot `/internal/draft-news-lesson`, Bước 3 `LessonDraftPreview`, và trigger nhấn giữ Lưu.
  - Đồng bộ `docs/code-intel/CRIS_WORKSPACE_MAP.md`.
  - `tests/manual/news-inbox.md`: thêm `NF7` (nhấn giữ trên Android và iOS thật, chuột phải trên desktop), để `Chưa chạy`.
  - `tests/manual/knowledge-provenance.md`: đánh dấu case nào dùng `AddToLessonSheet` là đã thay bằng NF1–NF7.
- [ ] **Step 7:** Chạy `yarn intel status` và đủ `verification_gate`.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [ ] `TypeCheck`: PENDING
- [ ] `Lint`: PENDING
- [ ] `Unit News`: PENDING
- [ ] `Test`: PENDING
- [ ] `Intel Status`: PENDING
- [ ] `Doctor Delta`: PENDING
- [ ] `Boundary Check`: PENDING

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-news-factory-004/result.json`
- **Modified Files**:
  - `...`
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): Trước khi xoá một route, grep đường dẫn import (`@/app/api/...`), không chỉ chuỗi URL. Xoá route xong phải chạy `yarn next typegen`, nếu không tsc fail ở `.next/types/validator.ts`. jsdom không có `PointerEvent`, nên test nhấn giữ cần polyfill.
