# PLAN: Publication cho Topic và Section

- **Trạng thái:** `IN_PROGRESS` (Owner duyệt 2026-12-22: nội dung live, giữ nguồn tham khảo; `0007` đã áp dụng lên Turso và `2844b1d` đã deploy 2026-12-22, còn PB16–PB20 trên môi trường thật)
- **Ngày lập:** 2026-12-22
- **Mốc codebase đối chiếu:** `main` @ `d2e1c7f`
- **Phạm vi liên quan:** `knowledge-acquisition`, `roadmap-learning`, `tooling`
- **Tài liệu liên hệ:** [`ADR-0022`](../docs/adr/0022-owner-only-site-except-publication-link.md), [`ADR-0024`](../docs/adr/0024-ordered-roadmap-sections.md), [`PLAN-publication-agent-read.md`](./PLAN-publication-agent-read.md)

"group" trong yêu cầu được hiểu là **Section** (mục trong một Topic). Repo không có khái niệm gom nhiều Topic.

---

## 1. Mục tiêu & Ranh giới

**Mục tiêu:** Owner publish được cả một Topic hoặc một Section bằng một link `/p/<token>`. Người có link xem mục lục và đọc từng Lesson; agent đọc được bằng Markdown hoặc `cgent_read_publication`.

**Không làm:** publish/thu hồi qua MCP, `expiresAt`, chọn lẻ từng Lesson, tìm kiếm trong trang public, đổi link nội bộ trong nội dung Lesson (link sang trang riêng tư vẫn đòi đăng nhập), sửa `middleware.ts`, Python, dependency, ENV.

## 2. Hiện trạng đã kiểm chứng

- `Publication` chỉ có `newsItemId`, `roadmapItemId`; `lib/publication/service.ts` thêm loại mới bằng một cột FK và một key trong `TARGET_COLUMNS`.
- ADR-0022 chốt "không có trang danh sách cho Visitor" và token "không mở trang nào khác". Trang Topic là một trang danh sách, nên **cần ADR-0037**.
- `middleware.ts` đã mở cả tiền tố `/p/`, đường dẫn con không cần sửa.
- UI nhóm Lesson theo chuỗi `RoadmapItem.section`; một Section cũ có thể chưa có dòng `RoadmapSection`.
- Menu Topic và menu Section hiện chỉ có trên desktop (`canMutate`).
- Migration Turso dùng `prisma/migrations-turso/` và `yarn db:migrate`; `init-turso.sql` chỉ `CREATE TABLE IF NOT EXISTS` nên không tự thêm cột vào bảng đã có.

## 3. Thiết kế

### 3.1 Quyết định cần Owner chốt

| # | Câu hỏi | Đề xuất | Phương án khác |
|---|---|---|---|
| 1 | Link gồm những Lesson nào? | **Live**: mọi Lesson đang thuộc Topic/Section, kể cả bài thêm sau (khớp "Nội dung live" của ADR-0022) | Chốt danh sách lúc publish: bài mới không lộ, nhưng thêm bảng membership và phải publish lại để cập nhật |
| 2 | Trang public có mục "Nguồn tham khảo"? | **Giữ** như Lesson đang publish hôm nay, ghi rõ vào ADR-0037 | Ẩn ở mọi trang `/p/` của Lesson (đổi behavior link đã gửi, đúng chữ ADR-0022) |

Mặc định không hỏi: Lesson chưa có nội dung bị ẩn khỏi mục lục; Lesson Status, tiến độ, review không bao giờ hiện.

### 3.2 Dữ liệu

`Publication` thêm `roadmapId String? @unique` và `sectionId String? @unique`, `onDelete: Cascade`. Migration mới trong `prisma/migrations-turso/`, cập nhật `init-turso.sql` và fixture SQL test.

### 3.3 URL

| Đường dẫn | Nội dung |
|---|---|
| `/p/<token>` | Mục lục: tên, mô tả, danh sách Lesson theo Section |
| `/p/<token>/l/<lessonSlug>` | Một Lesson, dùng lại `PublicLessonView`, có link về mục lục |
| `.md` hoặc `Accept: text/markdown` | Markdown của hai trang trên |

Đoạn `/l/` để slug Lesson không đụng route `/p/<token>/markdown`.

**Invariant bảo mật:** Lesson trong đường dẫn con phải được tra **trong phạm vi của token** (cùng Topic, hoặc cùng Section), không bao giờ tra theo slug đơn lẻ. Ngoài phạm vi trả cùng một 404.

### 3.4 Membership của Section

Lesson thuộc Section khi cùng Topic và `normalizeTitle(item.section)` bằng tên Section, giống cách UI đang nhóm. Publish một Section chưa có dòng `RoadmapSection` thì tạo dòng đó mà **không được đổi thứ tự hiển thị**.

Đổi tên Section giữ link. Bỏ Section, gộp vào Section khác hoặc xoá Topic thì link chết.

### 3.5 UI

- Topic: nút Publish / Copy link / Thu hồi ở đầu trang, có cả trên mobile.
- Section: cùng nút đó trong phần thân Section đang mở (header đã chật trên mobile).
- Detail Lesson: một dòng "Đang chia sẻ qua link Topic/Section" khi bài nằm trong link đã publish, để Owner không viết ghi chú riêng vào bài đang công khai.

### 3.6 Agent

- `/api/v1/publications/[token]` trả thêm type `topic`, `section`; nhận slug Lesson và kiểm phạm vi.
- `cgent_read_publication` trả mục lục (id, slug, title, section; không kèm nội dung) cho Topic/Section, và nội dung cho link Lesson con.

## 4. Phase

| Phase | Việc | Xong khi |
|---|---|---|
| 1 | ADR-0037, cập nhật định nghĩa Publication trong `GLOSSARY.md`; schema và migration; service | Test service: publish, thu hồi, cascade |
| 2 | Loader, trang mục lục và Lesson con, Markdown, rewrite | Test route: slug ngoài phạm vi → 404; không lộ trường riêng tư |
| 3 | API publish/thu hồi, UI Topic, Section, dòng báo ở Lesson | Browser 375px và desktop |
| 4 | MCP, instructions, skill `cgent`, code map, kịch bản manual | `yarn mcp:build`, test MCP, `yarn intel status` |

**Verify:** `yarn tsc --noEmit -p .`, `yarn lint`, `yarn test`, `yarn test:schema-sql --check`, `yarn doctor --check`, `yarn intel status`, `yarn agents:sync --check`.

## 5. Rủi ro

| Rủi ro | Cách giảm |
|---|---|
| Lộ bài ngoài ý muốn: một link mở cả Topic, bài thêm sau cũng lộ (nếu chọn live) | Dòng báo ở Lesson, bước xác nhận ghi số bài trước khi publish |
| Đọc được Lesson của Topic khác qua slug | Invariant 3.3 và test riêng |
| Deploy trước migration làm hỏng cả link đang dùng | Chạy `yarn db:migrate --remote` (xem `pending`), rồi `--apply`, **trước** khi push `main` |
| `_MigrationHistory` trên Turso thiếu file cũ: `--apply` chạy lại cả `UPDATE` của `0004` | Chỉ `--apply` khi `pending` đúng một file `0007`; nếu nhiều hơn thì chạy riêng 4 câu SQL của `0007` |
| Tạo dòng `RoadmapSection` làm đảo thứ tự Section | Test thứ tự trước và sau khi publish |
| Đổi slug Lesson làm link con cũ chết | Chấp nhận; link mục lục vẫn sống |

## 6. Chưa kiểm

- `cgent_search_knowledge` trả rỗng (index chưa sẵn sàng), chưa đối chiếu được Lesson nào của Owner.
- Trạng thái ledger `_MigrationHistory` trên Turso thật.
- Rewrite theo header `Accept` cho đường dẫn con trên Vercel.
