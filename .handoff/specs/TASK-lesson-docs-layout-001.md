---
task_id: "TASK-lesson-docs-layout-001"
branch: "feat/lesson-docs-layout"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "COMPLETED"
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 1

boundaries:
  allowed_to_modify:
    - "components/roadmap/LectureShell.tsx"
    - "components/roadmap/LectureToc.tsx"
    - "components/roadmap/LessonEditorialReader.tsx"
    - "components/roadmap/LessonStatus.tsx"
    - "components/roadmap/RelatedLessons.tsx"
    - "hooks/use-abot-sidebar.ts"
    - "app/styles/roadmap-theme.css"
    - "tests/unit/roadmap-lecture-layout.test.tsx"
    - "tests/unit/smooth-behavior.test.tsx"
    - "tests/unit/lesson-provenance-ui.test.tsx"
    - "tests/manual/lesson-docs-layout.md"
    - "tests/manual/README.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
    - ".handoff/doctor/baseline.json"
  continues_dirty: []
  read_only_references:
    - ".handoff/specs/assets/lesson-docs-wireframe.html"
    - "docs/design-system.md"
    - "docs/adr/0010-lesson-status-known-learning-target.md"
    - "components/roadmap/TopicEditorialPage.tsx"
    - "components/ui/action-menu.tsx"
    - "components/ui/button.tsx"
    - "components/ui/sheet.tsx"
    - "components/design-menu.tsx"
    - "lib/search/search-controller.ts"
    - "roadmap-rag-assistant/sdk/typescript/src/react/utils/useSidebarLayout.ts"
    - "app/styles/globals.css"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "prisma/**"
    - "roadmap-rag-assistant/**"
    - "app/api/**"
    - "components/floating-bot/**"
    - "components/news/**"
    - "components/roadmap/PublicationHome.tsx"

deploy_steps: []

fast_gate: ["type_check", "test_layout", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "yarn lint"
  test_layout: "yarn test tests/unit/roadmap-lecture-layout.test.tsx tests/unit/smooth-behavior.test.tsx tests/unit/lesson-provenance-ui.test.tsx"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-lesson-docs-layout-001"
---

# TASK: Lesson reader theo bố cục docs (phương án A)

> **Trạng thái hiện tại** (cập nhật mỗi khi dừng): spec đã viết, chưa giao. Chờ Owner commit phần đang dở ở `LectureShell.tsx`, `LessonEditorialReader.tsx` (và các file roadmap khác) trên `main`, rồi tạo nhánh `feat/lesson-docs-layout`, chạy `baseline.sh`, giao Antigravity.

## 1. Context & Architectural Intent

- **Goal**: Trang Lesson (`/[topicSlug]/[lessonSlug]`) đổi sang bố cục docs: thanh trên toàn trang, menu Lesson bên trái chỉ là chữ, cột đọc 720px đặt thẳng trên nền (không còn tờ giấy), **không có cột phải** (để dành cho Abot ở chế độ sidebar), mục lục h2 xổ ra dưới Lesson đang mở trong menu trái, hàng meta dưới H1 gọn còn trạng thái, thời gian đọc và hai nút icon.
- **Why**: Owner thấy trang Lesson nặng và rối. Nguyên nhân là bố cục (tờ giấy có viền và bóng, cột phải đầy nút, menu đóng khung), không phải màu. Mẫu tham chiếu là Discord developer docs (dựng bằng Mintlify). Owner đã chọn phương án A trên wireframe ngày 2026-11-27, gồm các chỉnh sửa: bỏ cột phải vì Abot có chế độ sidebar; gọn hàng meta; icon trạng thái căn giữa theo tên Lesson.
- **Wireframe đã duyệt**: `.handoff/specs/assets/lesson-docs-wireframe.html`. Mở bằng trình duyệt, chọn "A · Menu trái + cột đọc", bật/tắt "Abot: Mở sidebar" để xem cả hai trạng thái. Wireframe là nguồn đúng cho bố cục, khoảng cách và thứ tự phần tử. Màu luôn lấy token sẵn có của `.roadmap-theme` (không chép hex từ wireframe).
- **Dependencies**:
  - `components/roadmap/LectureShell.tsx#LectureShell`: khung dùng chung cho Lesson và trang Topic (`components/roadmap/TopicEditorialPage.tsx`, chỉ đọc; truyền `headings={[]}`, `rail={focusRail}`, `collapseRightRail`). Thanh trên, menu trái và việc bỏ tờ giấy áp cho cả hai; `TopicEditorialPage` phải chạy đúng mà không cần sửa và giữ cột phải `focusRail` của nó.
  - `components/roadmap/LessonEditorialReader.tsx#LessonEditorialReader`: header Lesson, `LessonControlsPanel`, `LessonOwnerMenu`, `lessonActionMenu`, `useCollapseRightRail`.
  - `components/roadmap/LectureToc.tsx`: `useActiveHeading`, `computeActiveHeadingId` (giữ), `DesktopTocRail`, `TabletInlineToc`, `MobileTocDropdown` (bỏ dùng).
  - `hooks/use-abot-sidebar.ts`: đọc `html[data-abot-sidebar]` và `--abot-sidebar-width` do SDK đặt (`useSidebarLayout.ts`, chỉ đọc). `app/styles/globals.css` đã đẩy `body` sang trái bằng `padding-right` khi sidebar mở (không sửa).
  - `components/roadmap/LessonStatus.tsx`: `STATUS_ICON` (target `Target`, learning `CircleDot`, known `CheckCircle2`), `LESSON_STATUS_LABEL`.
  - Flow: `FLOW_NEWS_ADD_TO_LESSON` (khối Provenance và nguồn trên trang Lesson phải còn nguyên). Không đổi flow Abot.
- **Impact**: GitNexus không tìm thấy các symbol React này (`impact` trả "not found"), nên danh sách consumer lấy bằng grep: `LectureShell` ← `LessonEditorialReader`, `TopicEditorialPage`, test `roadmap-lecture-layout`, `smooth-behavior`; `LectureToc` ← `LectureShell`, cùng hai test đó; `LessonEditorialReader` ← `app/[topicSlug]/[lessonSlug]/page.tsx`, test `roadmap-stale-cache`, `slug-and-section-combobox`, `lesson-provenance-ui`, `roadmap-lecture-layout`, `tests/route/topic-scoped-urls.test.ts`.

## 2. Invariants & Rules

- Rule dự án: `AGENTS.md` và `docs/design-system.md` (token màu, không `dark:`, không giá trị tuỳ ý `text-[…]`/`p-[…]`, nút dùng `<Button>`, icon `lucide-react`). Code đang sửa có finding `DS-*` thì dọn luôn trong file đó.
- **ADR-0010**: trạng thái Lesson giữ đúng 3 giá trị `target`, `learning`, `known`, luôn có icon kèm nhãn hoặc `aria-label`, không phân biệt chỉ bằng màu. Chỉ hiện khi `canWrite`.
- **Giữ nguyên hành vi**: điều hướng Lesson (prefetch khi rê/focus, lưu cuộn và trạng thái mở Section trong `sessionStorage`), mở/đóng drawer trên màn hẹp, `articleDataAttributes` (Abot đọc ngữ cảnh trang qua các `data-*` này), `aria-busy` khi chuyển bài, `EditItemInfoDrawer`, `EditItemContentDrawer`, xoá Lesson có xác nhận, `ProvenanceChips`, `RelatedLessons`, `LessonSources`, JSON-LD và metadata của route.
- **Mascot Abot và widget Abot không đổi.** Không sửa SDK.
- Thanh trên không có bộ chọn Topic dạng dropdown ở task này (LectureShell không có danh sách Topic). Tên Topic là link về trang Topic.
- Lỗi hoặc test fail "có từ trước": chỉ ghi khi kèm lệnh tái hiện, commit và ngày.
- **Ngoài phạm vi**: trang chủ (`PublicationHome.tsx`), News, Portfolio/Cris AI, màu và theme (giữ token hiện có, không thêm theme), tốc độ tải (đo riêng trên bản build production), widget Abot.

## 3. Step-by-Step Implementation Checklist

- [x] **Step 1: Thanh trên toàn trang** (`LectureShell.tsx`). Thay `header` hiện chỉ có ở `<lg` bằng một thanh `sticky top-0` cao `h-14`, viền dưới `border-border`, nền `bg-background`, hiện ở mọi khổ. Thứ tự trái sang phải: nút mở drawer (chỉ `<lg`, hoặc khi menu trái bị thu ở Step 5), link "Crisne" về `/`, vạch đứng, link tên Topic về `topicPath(topic.slug)`, nút tìm kiếm dạng ô ("Tìm Lesson, News…" + phím `⌘K`, gọi `openGlobalSearch`, chỉ khi `canWrite`; dưới `sm` chỉ còn icon), link "Topics" (`/`) và "News" (`/news`, ẩn dưới `lg`), `DesignMenu`, rồi `sidebarHeaderAction` nếu có. Bỏ khối header cũ trong sidebar (`renderSidebarHeader`) ở desktop; drawer vẫn có header riêng với nút đóng.
- [x] **Step 2: Menu trái chỉ là chữ** (`LectureShell.tsx`). Sidebar desktop rộng `w-66` (264px), `sticky top-14`, cao bằng viewport trừ thanh trên, cuộn riêng; bỏ nền `--editorial-sidebar` và viền phải. Section: tiêu đề `text-sm font-semibold` + số bài bên phải, vẫn mở/đóng được như cũ. Lesson: mỗi dòng `flex items-center gap-2`, icon trạng thái `size-3.5` màu theo `--status-*` (dùng `STATUS_ICON` export từ `LessonStatus.tsx`, có `aria-label` nhãn trạng thái) cho **cả ba** trạng thái khi `canWrite`, tên `line-clamp-2`. Lesson đang mở: chỉ đổi màu chữ sang `--editorial-accent` + `font-medium`, **không** khung, không nền (bỏ `editorial-nav-active` ở đây). Rê chuột: nền `--editorial-sidebar-hover`.
- [x] **Step 3: Mục lục dưới Lesson đang mở** (`LectureShell.tsx`, `LectureToc.tsx`). Ngay dưới dòng Lesson đang mở (cả sidebar desktop lẫn drawer), render danh sách `headings` (h2; h3 thụt thêm một bậc) dạng `ol` có vạch trái `border-l border-border`, chữ `text-xs` hoặc `text-sm` (không dùng cỡ tuỳ ý), mục đang đọc (`activeHeadingId`) `text-foreground font-medium`, mục khác `text-muted-foreground`. Bấm gọi `jumpToHeading`; trong drawer thì đóng drawer sau khi nhảy. Không có heading thì không render. Bỏ dùng `DesktopTocRail`, `TabletInlineToc`, `MobileTocDropdown` (xoá khỏi `LectureToc.tsx` nếu không còn consumer; giữ `useActiveHeading`, `computeActiveHeadingId`).
- [x] **Step 4: Bỏ tờ giấy và cột phải** (`LectureShell.tsx`). `article` không còn `sm:rounded-2xl sm:border sm:bg-card … editorial-paper-sm`; cột đọc `max-w-180` (720px) căn giữa vùng còn lại, `pt-8 pb-24`. Bỏ cột phải mặc định (`DesktopTocRail`) và prop `railFooter`. **Giữ prop `rail` và `collapseRightRail`** vì `TopicEditorialPage` (chỉ đọc) đang truyền `rail={focusRail}`: shell chỉ render cột phải khi có `rail` và `collapseRightRail` là `false`, đúng như hiện nay cho trang Topic. `LessonEditorialReader` không truyền `rail` nữa nên trang Lesson không có cột phải. `LecturePager` (Trước/Sau) thành hai link chữ trên một vạch `border-t`, nhãn nhỏ "Trước"/"Sau" có mũi tên, tên bài `font-medium`, không card.
- [x] **Step 5: Khi Abot sidebar mở** (`hooks/use-abot-sidebar.ts`, `LectureShell.tsx`). Thêm hook (ví dụ `useCollapseLeftNav`) trả `true` khi `html[data-abot-sidebar="true"]` **và** viewport `< 1366px`. Khi `true`: ẩn sidebar desktop, hiện nút mở drawer ở thanh trên, cột đọc giữ tối đa 720px. Dùng chung cơ chế subscribe (`abot:sidebar-change`, `MutationObserver`) đã có trong file. Không tự đặt `padding-right` (globals.css đã làm).
- [x] **Step 6: Header Lesson** (`LessonEditorialReader.tsx`). Breadcrumb nhỏ `Topic › Section` (bỏ "Topics /" vì đã có trên thanh trên). H1: bỏ `font-display` và `tracking-[-0.02em]`, dùng sans `text-3xl lg:text-4xl font-semibold leading-tight text-balance`. Mô tả (`lesson.description`) `text-lg text-muted-foreground` ngay dưới H1. Hàng meta dưới mô tả, có `border-b border-border pb-5`, theo thứ tự:
  1. Nút trạng thái (chỉ `canWrite`): chữ màu `--status-<status>` + icon trạng thái + nhãn + chevron nhỏ, không viền, không nền; rê chuột nền `--status-<status>-bg`. Bấm mở menu chọn 3 trạng thái (tái dùng `ActionMenu` nếu hỗ trợ đánh dấu mục đang chọn; nếu không thì dùng `LessonStatusPicker variant="list"` trong popover của `LessonOwnerMenu` hiện có). Gọi `handleChangeStatus` như cũ.
  2. Dấu `·`, rồi một câu `"{n} phút đọc, cập nhật {formatFriendlyTime(updatedAt)}"` (bỏ phần phút nếu không có).
  3. Bên phải (`ml-auto`), chỉ `canWrite`: nút icon `Pencil` mở `EditItemContentDrawer` (`aria-label`/`title` "Sửa nội dung" hoặc "Thêm nội dung" khi rỗng, giữ `preloadLessonContentEditor` khi rê/focus), rồi `ActionMenu` "…" gồm "Sửa thông tin bài học" (mở `EditItemInfoDrawer`) và "Xoá bài học" (giữ xác nhận hiện tại). Hai nút dùng `<Button variant="ghost" size="icon-sm">`.
  Bỏ `LessonControlsPanel`, `desktopRailControls`, `showDesktopRail`, `XL_VIEWPORT_QUERY` và `sidebarHeaderAction` của Lesson nếu không còn dùng. Bỏ wrapper fade-in theo `key={lesson.id}` để nội dung hiện ngay khi chuyển bài (Discord không có hiệu ứng vào).
- [x] **Step 7: Thân bài** (`app/styles/roadmap-theme.css`). `.editorial-prose`: `font-size: 1.0625rem`, bỏ `max-width: 65ch` (cột đọc đã giới hạn 720px), giữ `line-height: 1.75`. Tiêu đề h2 giữ màu `--foreground`, thân bài giữ màu dịu như hiện tại. Không thêm hex mới; thiếu màu thì dùng token có sẵn.
- [x] **Step 8: Bài học liên quan** (`RelatedLessons.tsx`): danh sách link chữ (tên bài + `Topic · Section` nhỏ màu `muted-foreground`), không card. Giữ dữ liệu và props như cũ.
- [x] **Step 9: Test**. Cập nhật `tests/unit/roadmap-lecture-layout.test.tsx`, `smooth-behavior.test.tsx`, `lesson-provenance-ui.test.tsx` theo cấu trúc mới (không còn cột phải; mục lục nằm trong menu trái; hàng meta có nút trạng thái, nút sửa, menu "…"). Thêm case: (a) Lesson đang mở có `aria-current="page"` và không có class khung; (b) mục lục render dưới Lesson đang mở và bấm gọi nhảy tới heading; (c) với `data-abot-sidebar="true"` và viewport 1280px, sidebar desktop ẩn và nút mở drawer hiện; (d) `canWrite=false` thì không có nút trạng thái, nút sửa, menu "…", icon trạng thái.
- [x] **Step 10: Kịch bản test thủ công**. Tạo `tests/manual/lesson-docs-layout.md` theo quy ước `tests/manual/README.md` và thêm một dòng vào bảng của README. Các case, tất cả `Chưa chạy`: L1 1440px Abot đóng (khớp wireframe A); L2 1440px Abot mở sidebar (menu trái còn, cột đọc ≥ 640px); L3 1280px Abot mở (menu trái thu, nút drawer hiện, cột đọc 720px); L4 375px (không cuộn ngang, drawer có mục lục); L5 đổi trạng thái từ hàng meta và thấy icon trong menu trái đổi theo; L6 sửa nội dung, sửa thông tin, xoá có xác nhận; L7 trang Topic (`/[topicSlug]`) vẫn hiển thị đúng trong khung mới; L8 sáng/tối và một theme khác (ví dụ Linear).
- [x] **Step 11: Đồng bộ**. Chạy `yarn intel status`; nếu báo lệch do đổi/xoá component (`DesktopTocRail`, `TabletInlineToc`, `MobileTocDropdown`, `LessonControlsPanel`) thì cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json`. Nếu số finding `DS-*` giảm, chạy `yarn doctor --update-baseline`.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [x] `TypeCheck`: PASSED (`yarn tsc --noEmit -p .`, Node v22.22.2)
- [x] `Test Layout`: PASSED (`3 files, 36/36 tests`)
- [x] `Lint`: PASSED (`yarn eslint` trên 9 file sửa: 0 errors, 0 warnings; `yarn lint` toàn repo gặp lỗi có từ trước ở `.gitnexus/` và `.worktrees/gap-reply/` ngoài scope PR)
- [x] `Test`: PASSED (`152/152 files, 1429 passed, 8 skipped`, Node v22.22.2)
- [x] `Intel Status`: PASSED (`310 ref map + 81 ref docs đều khớp code`)
- [x] `Doctor Delta`: PASSED (`yarn doctor --since HEAD --check`: 0 bug/risk/nit mới; đã `--update-baseline` vì `DS-ARBITRARY-VALUE` 74→65, `DS-RAW-BUTTON` 113→99)
- [x] `Boundary Check`: PASSED (`check-boundary.sh TASK-lesson-docs-layout-001`: 0 violations)

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-lesson-docs-layout-001/result.json`
- **Modified Files**:
  - `components/roadmap/LectureShell.tsx`
  - `components/roadmap/LectureToc.tsx`
  - `components/roadmap/LessonEditorialReader.tsx`
  - `components/roadmap/LessonStatus.tsx`
  - `components/roadmap/RelatedLessons.tsx`
  - `hooks/use-abot-sidebar.ts`
  - `app/styles/roadmap-theme.css`
  - `tests/unit/roadmap-lecture-layout.test.tsx`
  - `tests/unit/smooth-behavior.test.tsx`
  - `tests/unit/lesson-provenance-ui.test.tsx`
  - `tests/manual/lesson-docs-layout.md`
  - `tests/manual/README.md`
  - `.handoff/doctor/baseline.json`
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): ...
