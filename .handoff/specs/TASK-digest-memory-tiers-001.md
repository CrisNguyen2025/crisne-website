---
task_id: "TASK-digest-memory-tiers-001"
branch: "feat/digest-memory-tiers-1-facets"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "COMPLETED"
assigned_executor: "claude-code"
max_attempts: 3
current_attempt: 0

boundaries:
  allowed_to_modify:
    - "lib/roadmap/digest-*.ts"
    - "lib/roadmap/practice.server.ts"
    - "components/digest/**"
    - "hooks/use-digest-swipe.ts"
    - "tests/unit/digest*"
    - "tests/route/digest*"
    - "tests/manual/digest.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
  continues_dirty: []
  read_only_references:
    - ".handoff/PLAN-digest-memory-tiers.md"
    - "docs/design-system.md"
    - "lib/roadmap/content-utils.ts"
    - "lib/roadmap/lesson-template.ts"
    - "docs/adr/**"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - ".env*"
    - "docs/adr/**"
    - "GLOSSARY.md"
    - "lib/roadmap/fsrs.ts"
    - "app/api/**"
    - "components/news/**"
    - "components/floating-bot/**"
    - "packages/**"
    - "prisma/**"
    - "roadmap-rag-assistant/**"
    - "app/digest/**"

deploy_steps: []

fast_gate: ["type_check", "digest_test", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "git ls-files -mo --exclude-standard -z -- '*.ts' '*.tsx' | xargs -0 yarn eslint"
  digest_test: "yarn vitest run tests/unit/digest tests/route/digest"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-digest-memory-tiers-001"
---

# Digest đợt 1 · Nhận mặt của Lesson, đáp án có code và bảng

> **Trạng thái hiện tại**: READY, chưa giao. Nhánh tạo từ `main`.

## 1. Context & Architectural Intent

- **Goal**: `/digest` biết mỗi Lesson có những mặt nào, câu hỏi thuộc mặt nào, và đáp án hiện được code và bảng. Đợt này **chưa ghi lịch, chưa đổi DB**.
- **Why**: 162/169 bài luôn lấy mục mở đầu. Code và bảng bị lọc bỏ nên 28 đoạn Ví dụ kết thúc bằng dấu `:` mà không có gì theo sau (plan mục 2).
- **Dependencies**: plan mục 3.1, 3.5, 3.6. `FLOW_DIGEST_ONE_HAND_RECALL`. `lib/roadmap/digest-content.ts#extractDigestPrompt`, `lib/roadmap/practice.server.ts#attachPractice`, `lib/roadmap/digest-queries.ts#mapReviewItem`. ADR-0014 (anchor), ADR-0017 (marker Provenance).

## 2. Invariants & Rules

- Không gửi HTML xuống client, không dùng `dangerouslySetInnerHTML`. Code, ô bảng và chữ đều là chuỗi thuần, React tự escape.
- `/digest` vẫn không ghi DB và không gọi LLM. Giữ nguyên vuốt, hoàn tác, khôi phục phiên, công tắc "Kết hợp / Chỉ ôn nhẩm".
- Dùng lại `splitHtmlSections`, `normalizeHeadingForIgnore`, `cleanDigestLabel`, `truncateAtBoundary` đang có. Không thêm parser mới, không viết regex lồng trên HTML (repo tránh ReDoS).
- Không kết nối Turso, không đọc `.env*`. Test dùng fixture. Architect tự chạy lại phép đo trên 169 bài khi verify.
- Ngoài phạm vi: cột `reviewFacet`, chấm điểm, cầu thang bậc nhớ, đổi bố cục màn hình.

## 3. Step-by-Step Implementation Checklist

- [ ] **Step 0 · Preflight**: chạy impact cho `extractDigestPrompt`, `attachPractice`, `DigestPrompt` (GitNexus nếu index đã mới, không thì tìm kiếm văn bản và ghi rõ nguồn). Risk HIGH thì dừng, báo Architect.

- [ ] **Step 1 · Kiểu dữ liệu** (`digest-types.ts`):
  - `DigestFacet = "overview" | "mechanism" | "practice" | "limits"`.
  - `DigestBlock` = `{ kind: "text"; text }` | `{ kind: "bullet"; text }` | `{ kind: "code"; text }` | `{ kind: "table"; header: string[]; rows: string[][] }`.
  - `DigestPrompt`: thay `excerptParagraphs` bằng `blocks: DigestBlock[]`, thêm `facet: DigestFacet | null`. Giữ `kind`, `promptTopic`, `anchor`, `truncated`. Bỏ hẳn trường cũ, không để song song.

- [ ] **Step 2 · Nhận mặt** (`digest-content.ts`):
  - Cắt Lesson theo **H2**; các H3 bên trong thuộc về H2 chứa nó.
  - So khớp trên tiêu đề đã bỏ số thứ tự, bỏ dấu, viết thường. Xét đúng thứ tự này, gặp nhóm đầu tiên khớp thì dừng:

    | Thứ tự | `facet` | Cụm từ (đã bỏ dấu) |
    |---|---|---|
    | 1 | `limits` | luu y, trade-off, khi nao, kiem thu, loi thuong gap, bay |
    | 2 | `practice` | vi du, ap dung, cac buoc |
    | 3 | `mechanism` | co che, so sanh chi tiet, hoat dong |
    | 4 | `overview` | tong quan, boi canh, muc tieu, ban chat, bai toan |

  - Khớp theo ranh giới từ ("bay" không khớp "trình bày"). "trade off" và "trade-off" là một.
  - "Bối cảnh & Tiêu chí so sánh" là `overview`. Tiêu đề nằm trong `IGNORED_HEADING_SET` thì bỏ qua.
  - Hai H2 cùng mặt: lấy mục đầu **có nội dung mở ra được**. Mặt không có nội dung thì coi như bài không có mặt đó.
  - Thêm một hàm trả về các mặt có sẵn theo thứ tự `overview → mechanism → practice → limits`, mỗi mặt kèm `DigestPrompt`. Bài không nhận ra mặt nào thì dùng đường cũ với `facet: null`.

- [ ] **Step 3 · Trích khối**:
  - Đi theo thứ tự trong tài liệu. Tối đa 480 ký tự chữ, **một** khối code, **một** bảng.
  - Code: giữ xuống dòng và thụt lề, tối đa 15 dòng. Bảng: hàng tiêu đề cộng tối đa 5 hàng.
  - Đoạn chữ kết thúc bằng `:` thì khối liền sau (danh sách, code, bảng) phải đi kèm. Không có khối nào theo sau thì bỏ đoạn đó, trừ khi nó là đoạn duy nhất.
  - Mục chỉ có code hoặc bảng vẫn là mục hợp lệ.
  - Cắt bớt bất cứ thứ gì thì `truncated = true`.
  - Kiểm với cả HTML từ Lexical (`code.block`, `<br>` giữa các dòng, `<span>` tô màu) và HTML từ Markdown (`pre > code`).

- [ ] **Step 4 · Ghép câu với mặt** (`practice.server.ts`, `digest-queries.ts`):
  - Mặt của câu là mặt của H2 chứa `evidence.anchor` (anchor có thể là H3 bên trong). Không có anchor thì tìm H2 chứa `evidence.quote`.
  - Đợt này giữ cách chọn câu hiện tại. Bài có câu thì `item.prompt` là mặt của câu đó, bài không có câu thì là mặt có sẵn đầu tiên. Câu không xác định được mặt vẫn dùng được, `prompt` về mặt đầu tiên.
  - `pins` khi khôi phục phiên phải cho ra lại đúng câu và đúng mặt.

- [ ] **Step 5 · Hiển thị** (`DigestSessionView.tsx`, `DigestPracticeView.tsx`):
  - Dùng chung một component vẽ `DigestBlock[]` cho cả ôn nhẩm và lời giải của câu hỏi.
  - Trên câu hỏi có một dòng: tên bài, rồi mục. Nhãn mục: Tổng quan, Cơ chế, Ví dụ, Lưu ý.
  - Câu hỏi nhẩm: `overview` "{Tên bài} giải quyết việc gì?" · `mechanism` "{Tên bài} chạy thế nào?" · `practice` "{Tên bài} áp dụng ra sao?" · `limits` "{Tên bài}: khi nào dễ sai?". `facet: null` giữ câu hiện tại.
  - Code và bảng cuộn ngang trong khung riêng, có `tabIndex={0}` và tên cho trình đọc màn hình. Trang không cuộn ngang ở 320px.
  - `truncated` thì có link "Xem đủ trong bài" tới đúng anchor.

- [ ] **Step 6 · Vuốt**: thêm `table` vào `INTERACTIVE_OR_SCROLL_SELECTOR` trong `use-digest-swipe.ts`.

- [ ] **Step 7 · Test**: khung khái niệm, thực hành, so sánh (lấy tiêu đề thật từ `lesson-template.ts`); không có H2; tiêu đề đánh số; hai H2 cùng mặt mà mục đầu rỗng; "trình bày" không ra `limits`; đoạn `:` theo sau bởi code, bảng, danh sách, không gì cả; code 16 dòng; bảng 6 hàng; bảng không có `<thead>`; ô bảng chứa `<script>` hoặc `&lt;img onerror&gt;` chỉ hiện thành chữ; anchor ở H3; vuốt bắt đầu trên bảng không đổi thẻ. Test cũ chỉ sửa phần tên trường, không nới điều kiện.

- [ ] **Step 8 · Đồng bộ**: cập nhật bước 2 của `FLOW_DIGEST_ONE_HAND_RECALL` trong map. Thêm kịch bản code và bảng vào `tests/manual/digest.md`, ghi `Chưa chạy` nếu chưa thử trình duyệt.

**Xong khi**: mọi gate qua, và không test nào cho ra đáp án kết thúc bằng `:` mà thiếu khối đi kèm. Architect đo lại trên dữ liệu thật: ít nhất 162/169 bài có từ 3 mặt.

## 4. Verification Gate Results

- [ ] `type_check`: PENDING
- [ ] `lint`: PENDING
- [ ] `digest_test`: PENDING
- [ ] `test`: PENDING
- [ ] `intel_status`: PENDING
- [ ] `doctor_delta`: PENDING
- [ ] `boundary_check`: PENDING

## 5. Execution Audit Log

- **Result file**: `.handoff/runs/TASK-digest-memory-tiers-001/result.json`
- **Modified Files**: (Executor điền)
- **Blast radius**: (Executor điền, kèm nguồn: GitNexus hay tìm kiếm văn bản)
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): ...

- 2026-12-16 · Claude Code thực thi trên nhánh `feat/digest-memory-tiers` (gộp 3 đợt, không dùng nhánh riêng trong frontmatter). Gate tự động đạt.
