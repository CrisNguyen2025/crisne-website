---
task_id: "TASK-digest-memory-tiers-003"
branch: "feat/digest-memory-tiers-3-ui"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "IN_PROGRESS"
assigned_executor: "claude-code"
max_attempts: 3
current_attempt: 0

boundaries:
  allowed_to_modify:
    - "app/digest/**"
    - "lib/roadmap/digest-*.ts"
    - "components/digest/**"
    - "hooks/use-digest-*.ts"
    - "app/styles/globals.css"
    - "tests/unit/digest*"
    - "tests/route/digest*"
    - "tests/manual/digest.md"
    - "tests/manual/README.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
  continues_dirty: []
  read_only_references:
    - ".handoff/PLAN-digest-memory-tiers.md"
    - ".handoff/specs/assets/digest-memory-tiers-design.html"
    - "docs/design-system.md"
    - "app/styles/apple-theme.css"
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
    - "components/ui/**"

deploy_steps: []

fast_gate: ["type_check", "digest_test", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "git ls-files -mo --exclude-standard -z -- '*.ts' '*.tsx' | xargs -0 yarn eslint"
  digest_test: "yarn vitest run tests/unit/digest tests/route/digest"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-digest-memory-tiers-003"
---

# Digest đợt 3 · Cầu thang 5 bậc và bố cục mới

> **Trạng thái hiện tại**: READY, **chưa giao được**: chờ đợt 2 vào `main`. Chưa có `recordDigestReviewAction` trên nhánh thì Executor dừng với `ABORTED`.

## 1. Context & Architectural Intent

- **Goal**: dựng `/digest` theo thiết kế Owner đã duyệt ngày 2026-12-16.
- **Bản thiết kế**: `.handoff/specs/assets/digest-memory-tiers-design.html`. Mở bằng trình duyệt và **bấm thử trước khi code**. `#R` là bản điện thoại bấm được; `#R2`…`#R9` từng trạng thái; `#K1`, `#K2` nền tối; `#D1`, `#D2`, `#D3` desktop. Số đo, khoảng cách và chữ lấy từ khối `R` trong file. Lịch, số bài trong đó là giả.
- **Dependencies**: plan mục 3.3, 4, 7. `FLOW_DIGEST_ONE_HAND_RECALL`. Không đổi hợp đồng của hai action ghi lịch.

## 2. Invariants & Rules

- `docs/design-system.md` thắng khi lệch với file thiết kế về **cách viết**: token thay hex, `<Button>` thay `<button>`, `lucide-react`, thang Tailwind gần nhất. File thiết kế thắng về **bố cục, thứ tự, chữ**.
- Không streak, điểm, biểu đồ, gradient, mascot mới, dependency mới.
- Không có trạng thái nào chỉ phân biệt bằng màu. Vùng chạm từ 44px.
- `framer-motion` cho chuyển động viên, chỉ `transform`, dưới 0,7 giây, tắt khi `prefers-reduced-motion`.
- Không dùng "progress", "level", "mastery" trong tên biến hay chữ trên màn. Bậc nhớ không phải Lesson Status (ADR-0010).
- `.env.local` trỏ vào Turso thật. Thử trình duyệt phải dùng SQLite tạm.

## 3. Step-by-Step Implementation Checklist

- [ ] **Step 0 · Preflight**: kiểm điều kiện đầu spec. Mở file thiết kế, đi trọn một lượt. Đọc `tests/manual/README.md` và `tests/manual/digest.md`.

- [ ] **Step 1 · Bậc nhớ**: hàm thuần từ `reviewIntervalDays`: `null` Chưa ôn · dưới 7 Mới nhớ · dưới 21 Quen · dưới 60 Chắc · từ 60 Vững. Test đúng các mốc 6,9 · 7 · 20,9 · 21 · 59,9 · 60. `loadDigestOverview` trả thêm số bài `known` ở mỗi bậc trong Topic đang chọn, đọc bằng một truy vấn chỉ lấy `id` và `reviewIntervalDays`.

- [ ] **Step 2 · Cầu thang**:
  - 5 bậc, mỗi bài một viên. Bản lớn cao 172px ở Hôm nay và Hết lượt, có tên bậc và số bài. Bản thấp 76px khi đang ôn, trên điện thoại. Desktop luôn dùng bản lớn.
  - Bài trong lượt có số 1, 2, 3 và nằm trên cùng của bậc. Viên xám: bài khác; đậm: bài đang hỏi hoặc chưa hỏi; `primary`: vừa nhớ; nâu cam: vừa quên.
  - Trên 6 bài một bậc chỉ vẽ 6 viên. Số đếm luôn đúng, và viên của lượt này luôn được vẽ.
  - Đáp án đúng hoặc sai là viên đổi bậc ngay theo lịch dự tính; chạm Đoán, Nhớ, Dễ thì đổi theo. Kết quả server trả về thắng bản dự tính.
  - `role="img"`, `aria-label` đọc số bài từng bậc. Vị trí tính lúc chạy được dùng `style`.
  - Màu nâu cam: thêm token `--review-lapse` và `--review-lapse-foreground` vào `:root` và `.dark` của `globals.css` (sáng `#9a4a00` với chữ trắng, tối `#ffb340` với chữ `#09090b`). Không mượn token `--status-*`.

- [ ] **Step 3 · Hôm nay**: tiêu đề "N bài cần ôn" (N tối đa 3), cầu thang, danh sách bài của lượt kèm mục sẽ hỏi và hạn, nút "Ôn N bài" ở đáy. Còn bài khác thì một dòng "Còn M bài", không màu cảnh báo. Tên Topic ở góc phải mở `DigestTopicSheet`. Bỏ công tắc chế độ, bỏ chọn 1 hay 3 bài, bỏ phần lưu hai lựa chọn đó. Giữ trạng thái tải, lỗi, Topic không tồn tại và khôi phục phiên.

- [ ] **Step 4 · Đang ôn**:
  - Các lựa chọn và nút nằm ở nửa dưới. Đề hoặc đáp án dài thì vùng trên cuộn, nút đứng yên.
  - Sau khi trả lời: "Đúng" hoặc "Chưa nhớ"; dòng "Mới nhớ → Quen, gặp lại 24/12"; trả lời sai có thêm lựa chọn của Owner và lý do; đáp án; khối code hoặc bảng; "Xem đủ trong bài".
  - Đầu màn có "Hoàn tác" và nút `MoreHorizontal` mở `DigestSessionMenuSheet`. Nút này **không có trong file thiết kế** nhưng phải giữ, vì đó là lối dừng phiên giữa chừng và mở bài.

- [ ] **Step 5 · Hết lượt**: tiêu đề tối đa hai dòng ("2 bài lên bậc" / "1 bài gặp lại mai"), cầu thang, danh sách kèm bậc trước và sau, ngày gặp lại. Nút chính theo thứ tự ưu tiên: "Ôn lại N bài quên", "Ôn tiếp N bài", "Xong hôm nay". Nút phụ "Xong hôm nay" khi nút chính không phải nó.
  - **Ôn lại bài quên**: hỏi lại đúng mặt đó, **không gọi action ghi lịch**, không hiện Đoán/Nhớ/Dễ, không đổi viên. Dòng phụ: "Ôn thêm, lịch giữ nguyên". Chuyển tab hay reload giữa phần này vẫn không được ghi.

- [ ] **Step 6 · Không có bài đến hạn**: "Không có bài đến hạn", cầu thang, bài gần nhất kèm ngày, bài đang học dở và nút đọc tiếp. Không có bài đang học thì dùng `suggestedTarget`; không có cả hai thì nút về trang chủ. Topic trống có chữ riêng.

- [ ] **Step 7 · Desktop từ `lg`**: cột trái khoảng 420px giữ cầu thang và danh sách, cột phải tối đa 600px. Phím `1`–`3` chọn đáp án khi đang hỏi, `Enter` tiếp, `S` để sau, `Z` hoàn tác. Bỏ qua khi đang giữ `Ctrl`, `Alt`, `Meta`, khi sheet mở, khi đang ghi, khi focus ở ô nhập. Focus đang ở một nút thì `Enter` chỉ kích hoạt nút đó, không chạy hai lần.

- [ ] **Step 8 · Dọn**: xoá component, hàm, trường, key lưu trữ không còn ai dùng. `doctor` không có `DEAD-KNIP` hay `DS-*` mới.

- [ ] **Step 9 · Test**: mốc bậc; viên đổi bậc theo từng nút; server trả khác dự tính; trên 6 bài một bậc; ôn lại bài quên không gọi action, kể cả sau reload; thứ tự nút ở Hết lượt; phím tắt và `Enter` không chạy đôi; reduced motion; `axe-core` cho đủ các màn. Test cũ của hành vi đã bỏ thì xoá, không để `skip`.

- [ ] **Step 10 · Thử trình duyệt**: SQLite tạm, 320×568, 390×844, 430×932, 844×390, 1280×800, sáng và tối, zoom 200%. So từng màn với file thiết kế, ghi chỗ lệch và lý do. Ghi kết quả vào `tests/manual/digest.md`. Không có trình duyệt thì ghi `Chưa chạy`, không ghi `Pass`.

- [ ] **Step 11 · Đồng bộ**: cập nhật `FLOW_DIGEST_ONE_HAND_RECALL` trong map.

**Xong khi**: mọi gate qua và mọi màn khớp bản thiết kế, trừ các chỗ lệch đã ghi lý do.

## 4. Verification Gate Results

- [ ] `type_check`: PENDING
- [ ] `lint`: PENDING
- [ ] `digest_test`: PENDING
- [ ] `test`: PENDING
- [ ] `intel_status`: PENDING
- [ ] `doctor_delta`: PENDING
- [ ] `boundary_check`: PENDING

## 5. Execution Audit Log

- **Result file**: `.handoff/runs/TASK-digest-memory-tiers-003/result.json`
- **Modified Files**: (Executor điền)
- **Blast radius**: (Executor điền, kèm nguồn: GitNexus hay tìm kiếm văn bản)
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): ...

- 2026-12-16 · Claude Code thực thi trên nhánh `feat/digest-memory-tiers` (gộp 3 đợt, không dùng nhánh riêng trong frontmatter). Gate tự động đạt; còn chờ chạy thật trên trình duyệt (D11–D14 trong `tests/manual/digest.md`).
