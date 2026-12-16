---
task_id: "TASK-digest-memory-tiers-002"
branch: "feat/digest-memory-tiers-2-schedule"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "COMPLETED"
assigned_executor: "claude-code"
max_attempts: 3
current_attempt: 0

boundaries:
  allowed_to_modify:
    - "prisma/schema.prisma"
    - "prisma/init-turso.sql"
    - "prisma/migrations-turso/0006_digest_review_facet.sql"
    - "roadmap-rag-assistant/tests/fixtures/schema.sql"
    - "roadmap-rag-assistant/tests/test_lesson_status_pure.py"
    - "app/digest/**"
    - "lib/roadmap/digest-*.ts"
    - "lib/roadmap/practice.server.ts"
    - "components/digest/**"
    - "hooks/use-digest-*.ts"
    - "tests/unit/digest*"
    - "tests/route/digest*"
    - "tests/unit/db-migrate.test.ts"
    - "tests/manual/digest.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
  continues_dirty: []
  read_only_references:
    - ".handoff/PLAN-digest-memory-tiers.md"
    - "docs/adr/**"
    - "app/api/v1/roadmaps/items/[id]/route.ts"
    - "app/api/v1/roadmaps/items/[id]/practice/route.ts"
    - "lib/roadmap/fsrs.ts"
    - "tests/route/lesson-slug-transaction-db.test.ts"
    - "roadmap-rag-assistant/rag_service/**"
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
    - "roadmap-rag-assistant/rag_service/**"

deploy_steps:
  - "Sao lưu Turso, rồi Dev chạy `yarn db:migrate` để áp `0006_digest_review_facet.sql` TRƯỚC khi deploy Next.js. Deploy trước sẽ làm lỗi cả trang Topic và Lesson, vì nhiều truy vấn RoadmapItem đọc mọi cột."
  - "Quay lui: deploy lại bản cũ, giữ cột `reviewFacet`."

fast_gate: ["type_check", "digest_test", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "git ls-files -mo --exclude-standard -z -- '*.ts' '*.tsx' | xargs -0 yarn eslint"
  digest_test: "yarn vitest run tests/unit/digest tests/route/digest"
  test: "yarn test"
  schema_sql: "yarn test:schema-sql --check"
  python_test: "cd roadmap-rag-assistant && .venv/bin/python -m pytest -q"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-digest-memory-tiers-002"
---

# Digest đợt 2 · Ghi lịch ôn và nhớ mục sẽ hỏi lần sau

> **Trạng thái hiện tại**: READY, **chưa giao được**: chờ đợt 1 vào `main` và ADR-0036 có trong `docs/adr/`. Thiếu một trong hai thì Executor dừng với `ABORTED`.

## 1. Context & Architectural Intent

- **Goal**: ôn xong một bài trên `/digest` thì lịch của bài đổi thật. Nhớ thì lần sau hỏi mặt kế tiếp, quên thì hỏi lại đúng mặt đó.
- **Why**: `/digest` hiện không ghi gì. `PATCH /items/[id]` với `markReviewed` không có bước so khớp, gửi lại hai lần là giãn lịch hai lần.
- **Dependencies**: plan mục 3.2, 3.4, 5, 7. ADR-0010, 0025, 0031, 0036. `FLOW_DIGEST_ONE_HAND_RECALL`, `FLOW_ABOT_ACTIVE_RECALL_QUIZ`, `FLOW_LESSON_STATUS_UPDATE`. `lib/roadmap/fsrs.ts#computeFsrsNextReview`.
- Owner đã duyệt ngày 2026-12-16: `/digest` ghi lịch thật và thêm cột `reviewFacet`.

## 2. Invariants & Rules

- Kiểm Owner bằng `getDigestOwnerKey` **trước** mọi truy vấn. Validate input bằng `zod`.
- Không sửa `fsrs.ts`, route `items/[id]` hay luồng Quiz. Quiz và Reader không đụng `reviewFacet`.
- Không gọi `notifyRoadmapChanged`, không re-index RAG (ADR-0025). Không `revalidatePath`.
- `reviewFacet` là Owner-only: không có trong `full-export`, `/p/<token>`, trang Visitor, hay ngữ cảnh gửi LLM của Abot.
- **`.env.local` trỏ vào Turso thật.** Không chạy `db:push`, `db:migrate`, dev server hay script nào bằng file đó. Test ghi DB chỉ dùng SQLite tạm như `tests/route/lesson-slug-transaction-db.test.ts`.
- So mốc thời gian bằng mili giây (`parseUtcMs`), không so chuỗi: Python và Prisma ghi ISO khác định dạng.
- Ngoài phạm vi: cầu thang, bố cục mới, phím tắt, ôn lại bài quên. Đợt này chỉ thêm đủ nút để dùng được.

## 3. Step-by-Step Implementation Checklist

- [ ] **Step 0 · Preflight**: kiểm hai điều kiện ở đầu spec. Chạy impact cho `classifyReconcileRow`, `reconcileDigestLessons`, `digestReducer`, `StoredDigestSession`, `attachPractice`.

- [ ] **Step 1 · Cột mới**: `RoadmapItem.reviewFacet String?` trong `schema.prisma`, `init-turso.sql`, và migration `0006_digest_review_facet.sql` (`ALTER TABLE "RoadmapItem" ADD COLUMN "reviewFacet" TEXT;`). Sinh lại fixture bằng `yarn test:schema-sql`. Chạy `prisma generate`.

- [ ] **Step 2 · Chọn mặt**:
  - `null` hoặc giá trị lạ: mặt có sẵn đầu tiên.
  - Mặt đã lưu không còn trong bài: mặt có sẵn kế tiếp theo thứ tự, hết thì quay về đầu.
  - Sau khi ôn: `lapse` giữ mặt vừa hỏi; `hard`, `good`, `easy` sang mặt kế tiếp, hết thì quay vòng.
  - Từ đợt này **mặt quyết định câu**: có câu khớp mặt đang hỏi thì dùng, không có thì ôn nhẩm mặt đó. Thay cách chọn tạm của đợt 1.

- [ ] **Step 3 · Lịch trong thẻ**: `DigestReviewItem.schedule` gồm `reviewIntervalDays`, `easeScore`, `nextReviewAt`, `statusUpdatedAt`, `reviewFacet`. Bỏ các trường trùng ở ngoài nếu không còn ai dùng.

- [ ] **Step 4 · `recordDigestReviewAction`** (`app/digest/actions.ts`, logic DB đặt ở `lib/roadmap/digest-review.server.ts`):
  - Input: `lessonId`, `facet` (mặt vừa hỏi, hoặc `null`), `outcome` (`easy | good | hard | lapse`), `reviewedAt`, `expected: { nextReviewAt, statusUpdatedAt }`. `reviewedAt` do client tạo **một lần** cho mỗi lần chấm và giữ nguyên khi thử lại.
  - Từ chối `reviewedAt` quá 24 giờ trước hoặc quá 5 phút sau giờ server.
  - Trong một `$transaction`, theo đúng thứ tự:
    1. Bài không còn, hoặc không còn `known`: trả `unavailable`.
    2. `statusUpdatedAt` trong DB **bằng** `reviewedAt`: lần trước đã ghi xong mà mất phản hồi. Trả `ok` với lịch hiện tại, không ghi nữa.
    3. Hai mốc `expected` không khớp: trả `conflict` kèm lịch hiện tại, không ghi.
    4. Tính bằng `computeFsrsNextReview` với `now = reviewedAt` và giá trị **trong DB**. Ghi năm trường của Step 3, `statusUpdatedAt = reviewedAt`. Mặt kế tiếp tính ở server từ nội dung bài.
  - SQLite báo bận hoặc `P2034`: trả lỗi thử lại được. Không nuốt lỗi.

- [ ] **Step 5 · `undoDigestReviewAction`**: input `lessonId`, `before`, `after` (mỗi bên đủ năm trường). Chỉ khôi phục khi `nextReviewAt` và `statusUpdatedAt` hiện tại bằng `after`. Đã bằng `before` thì trả `ok`. Còn lại trả `conflict`.

- [ ] **Step 6 · Giữ bài vừa ôn trong phiên**:
  - `reconcileDigestSessionAction` nhận thêm `recordedIds` và `facets` (mặt đã ghim theo bài).
  - `classifyReconcileRow` không loại bài trong `recordedIds` vì lịch tương lai hoặc vì mốc thời gian. Vẫn loại bài đã xoá hoặc đổi Topic.
  - `facets` giữ đúng mặt đang hỏi dù `reviewFacet` trong DB đã sang mặt kế. Mặt ghim không còn trong bài thì dùng quy tắc Step 2 và báo "Câu hỏi đã thay đổi".

- [ ] **Step 7 · Reducer và lưu phiên v3**:
  - Mỗi bài trong lượt có tối đa một bản ghi `{ outcome, reviewedAt, before, after }`.
  - `pending = { lessonId, outcome, reviewedAt }` được lưu **trước** khi gọi server, xoá khi có kết quả. Khôi phục phiên mà còn `pending`: đưa id đó vào `recordedIds`; nếu `schedule.statusUpdatedAt` bằng `reviewedAt` thì coi như đã ghi và đi tiếp, không thì ở lại thẻ với lựa chọn cũ.
  - `pending` phải chứa đủ lịch trước khi ghi để hoàn tác được sau khi reload.
  - Hoàn tác lùi từng bước trong lượt: đang xem đáp án chưa ghi thì về câu hỏi; ngược lại về bài liền trước, nếu bài đó có bản ghi thì gọi `undoDigestReviewAction` trước rồi mới lùi.
  - Chỉ lưu id, mốc thời gian, số. Không lưu tên hay nội dung bài. Phiên v1, v2 bị bỏ, không chuyển đổi.

- [ ] **Step 8 · Nút chấm, dùng view hiện có**:
  - Câu hỏi, đúng: ba nút Đoán, Nhớ (chọn sẵn), Dễ, mỗi nút kèm ngày gặp lại; rồi "Bài tiếp". Đổi qua lại không gọi server.
  - Câu hỏi, sai hoặc "Không nhớ": chỉ "Bài tiếp", ghi `lapse`.
  - Ôn nhẩm, sau khi mở: "Quên" và "Nhớ". Bấm là ghi và sang bài.
  - "Để sau" không ghi.
  - Vuốt phải chỉ mở đáp án. **Sau khi mở đáp án thì tắt vuốt**, để không ghi lịch do lỡ tay.
  - Đang ghi thì khoá nút. Lỗi mạng: giữ thẻ và lựa chọn, báo lỗi, "Thử lại" dùng lại `reviewedAt`. `conflict`: báo "Bài này đã ôn ở nơi khác", không ghi, đi tiếp được.
  - Bỏ "Chưa đổi lịch ôn" và "Luyện lại câu này". Tổng kết ghi số bài nhớ, quên, để sau.
  - Rời phiên có bản ghi thì tải lại danh sách Hôm nay.

- [ ] **Step 9 · Test trên SQLite tạm**:
  - Ghi đủ năm trường cho bốn `outcome`; bài chưa có lịch và bài đã có lịch; vòng mặt đủ 4, 2 và 1 mặt.
  - Gửi lại cùng `reviewedAt` không giãn lịch lần hai. Quiz ghi xen giữa thì `conflict`. DB lưu `+00:00` không mili giây vẫn khớp.
  - Hoàn tác trả đủ năm trường, gồm các giá trị `null`; bị từ chối khi lịch đã đổi.
  - Visitor gọi cả hai action: không có truy vấn Prisma nào.
  - Chuyển tab và reload sau khi ghi: bài vẫn trong tổng kết, không ghi lại. Reload khi còn `pending`, cả hai nhánh.
  - Python: ngữ cảnh gửi LLM dựng từ một item có `reviewFacet` không chứa tên hay giá trị của trường này. Nếu lộ, dừng `ESCALATED`, không sửa `rag_service`.
  - `full-export` và trang chia sẻ không có `reviewFacet`.

- [ ] **Step 10 · Đồng bộ**: sửa map (model `RoadmapItem`, hai action, bất biến "không ghi DB" thành "chỉ ghi lịch ôn qua `recordDigestReviewAction`", `relatedAdrs` thêm ADR-0036). Thêm kịch bản ghi lịch vào `tests/manual/digest.md`, ghi rõ **phải dùng SQLite tạm**.

**Xong khi**: mọi gate qua, không có đường nào từ `/digest` ghi một lần ôn hai lần.

## 4. Verification Gate Results

- [ ] `type_check`: PENDING
- [ ] `lint`: PENDING
- [ ] `digest_test`: PENDING
- [ ] `test`: PENDING
- [ ] `schema_sql`: PENDING
- [ ] `python_test`: PENDING
- [ ] `intel_status`: PENDING
- [ ] `doctor_delta`: PENDING
- [ ] `boundary_check`: PENDING

## 5. Execution Audit Log

- **Result file**: `.handoff/runs/TASK-digest-memory-tiers-002/result.json`
- **Modified Files**: (Executor điền)
- **Blast radius**: (Executor điền, kèm nguồn: GitNexus hay tìm kiếm văn bản)
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): ...

- 2026-12-16 · Claude Code thực thi trên nhánh `feat/digest-memory-tiers` (gộp 3 đợt, không dùng nhánh riêng trong frontmatter). Gate tự động đạt. Migration `0006` đã chạy trên Turso 2026-12-17.
