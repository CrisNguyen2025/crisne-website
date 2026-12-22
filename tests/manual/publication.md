# Publication: link unlisted `/p/<token>` cho News Item

Phạm vi: `.handoff/PLAN-publication.md` Phase 1–2 (ADR-0022). Owner bấm **Publish** trong Reader ở `/news` để tạo link `/p/<token>`, gửi cho người khác. Người nhận mở link là đọc được bản read-only, không cần đăng nhập. Owner bấm **Thu hồi** thì link chết ngay.

File liên quan: `middleware.ts`, `lib/publication/*`, `app/(publication)/layout.tsx`, `app/(publication)/p/[token]/page.tsx`, `app/api/news/[id]/publication/route.ts`, `components/publication/PublicationControl.tsx`, `components/publication/PublicNewsItemView.tsx`, `components/news/NewsReaderPanel.tsx`, `components/site-chatbot.tsx`, `lib/news/queries.ts`.

Điều kiện:
- Database đã có bảng `Publication`.
  - Local: không áp lên `prisma/dev.db` vì file này đang được git track và đã cũ. Copy sang tên đang bị ignore (`prisma/test.db.<tên>`), chạy `DATABASE_URL=file:./test.db.<tên> npx prisma db push --skip-generate`, rồi chạy server với `DATABASE_URL` đó.
  - Turso: `yarn db:publication --apply`.
- Có ít nhất một News Item `ready`.
- Phía Owner chạy với `DEV_OWNER_BYPASS=true`, phía Visitor chạy với `DEV_OWNER_BYPASS=false` hoặc dùng cửa sổ ẩn danh trên môi trường thật.

## Case

| ID | Bước | Kỳ vọng |
|---|---|---|
| PB1 | Owner mở một bài `ready` trong Reader ở `/news`, bấm **Publish** | `POST /api/news/<id>/publication` trả 200; nút chuyển thành **Copy link** và **Thu hồi**; toast "Đã copy link chỉ đọc"; clipboard có `<origin>/p/<token>` |
| PB2 | Bấm **Publish** lại cho cùng bài (tải lại trang hoặc mở bài khác rồi quay lại) | Vẫn ra cùng token; DB chỉ có 1 dòng `Publication` cho bài đó |
| PB3 | Visitor (chưa đăng nhập) mở `/p/<token>` | 200; hiện meta, tiêu đề, link bài gốc, TL;DR, ý chính; không có ghi chú riêng, tags, nút sửa hay Abot; không có link dẫn vào khu Owner |
| PB4 | Xem mã nguồn HTML của trang ở PB3 | Có `noindex, nofollow`, `referrer=no-referrer`, `og:title`; không có `personalNote`, tags, `canonical` |
| PB5 | Visitor mở `/p/<token lạ>`, `/p`, `/portfolio`, `/news`, gọi `POST`/`GET /api/news/<id>/publication` | Token lạ 404; `/p`, `/portfolio`, `/news` 307 về `/login`; API 401 |
| PB6 | Owner bấm **Thu hồi** → **Xác nhận thu hồi**; Visitor tải lại link cũ | `DELETE` trả 204; nút về **Publish**; link cũ 404. Publish lại ra token mới, link cũ vẫn 404 |
| PB7 | Owner bỏ qua bài đang publish; Visitor mở link. Sau đó Owner lưu lại bài | Khi bị bỏ qua: 404. Sau khi lưu lại: link sống lại (nội dung live) |
| PB8 | Owner xoá hẳn bài đang publish | Link 404; DB không còn dòng `Publication` của bài đó (cascade) |
| PB9 | Mở `/p/<token>` ở bề rộng 375px | Không cuộn ngang; chữ không tràn |
| PB10 | Dán link `/p/<token>` (môi trường đã deploy) vào Zalo hoặc Messenger | Thẻ xem trước có tiêu đề, TL;DR, ảnh (nếu bài có thumbnail) |
| PB11 | Chạy `yarn db:publication` (dry-run) trên Turso | In `PRAGMA foreign_keys: 1` và `Publication: will be created`; sau `--apply`, chạy lại báo `already there` |
| PB12 | Màn hình ≤ 767px, Owner mở detail một Lesson | Có badge trạng thái và nút **Publish** (đã publish thì **Copy link**, **Thu hồi**); không có menu đổi trạng thái, sửa, xoá |
| PB13 | `curl <origin>/p/<token>.md` và `curl -H 'Accept: text/markdown' <origin>/p/<token>`; sau đó thu hồi và gọi lại | 200 `text/markdown` cùng nội dung; sau thu hồi cả hai trả 404 |
| PB14 | Mở `/p/<token>` bằng trình duyệt | Vẫn ra HTML; `<head>` có `link rel="alternate" type="text/markdown"` |
| PB15 | Trên agent đã kết nối `cgent`, dán link `/p/<token>` và hỏi nội dung | Agent gọi `cgent_read_publication`, không mở browser |
| PB16 | Desktop và ≤ 767px, Owner mở một Topic, bấm **Publish topic** | Hỏi xác nhận kèm số bài; sau đó có Copy link / Thu hồi; tải lại trang vẫn còn |
| PB17 | Trong Topic có Section, bấm **Publish mục** | Link mục lục chỉ có bài của Section; thứ tự Section trên trang Topic không đổi |
| PB18 | Mở `/p/<token>` của Topic khi chưa đăng nhập, bấm một bài, bấm **Mục lục** | Đọc được cả hai trang; không thấy Lesson Status, tiến độ, nút sửa; bài chưa có nội dung không hiện |
| PB19 | Sửa đường dẫn thành `/p/<token>/l/<slug của Topic khác>` | 404 |
| PB20 | Mở detail một Lesson nằm trong link Topic hoặc Section | Có dòng "Bài này đang công khai qua link…" |

## Ghi kết quả

### Lần chạy 2026-12-01 (chưa commit, trên `ef00547` + working tree)

Môi trường: `next dev` cổng 3334, `TURSO_*` để trống, `DATABASE_URL=file:./test.db.publication-check`. DB này copy từ `prisma/dev.db` rồi `prisma db push` (không đụng `prisma/dev.db`), seed 1 News Item `ready` kèm `personalNote` và tag riêng. Đã xoá sau khi chạy. Lượt Owner: `DEV_OWNER_BYPASS` theo `.env.local`. Lượt Visitor: `DEV_OWNER_BYPASS=false`. Trình duyệt trong app Claude (1024px và 375px) cùng `curl`. Kiểm dữ liệu bằng `sqlite3`.

| ID | Kết quả | Ghi chú |
|---|---|---|
| PB1 | Pass (một phần) | `POST` 200, DB có 1 dòng `Publication`, nút chuyển thành Copy link / Thu hồi. Chưa kiểm nội dung clipboard và toast (pane chạy ẩn) |
| PB2 | Chưa chạy trên browser | Đã khoá bằng test `tests/route/publication-route.test.ts` ("publishes idempotently…") |
| PB3 | Pass | 200, đúng nội dung, không thấy Abot (`find "Abot"` không ra kết quả) |
| PB4 | Pass | `curl`: có `noindex, nofollow`, `no-referrer`, `og:title`; không có `GHI-CHU-RIENG-OWNER`, `tag-rieng-owner`, `canonical` |
| PB5 | Pass | Token lạ 404; `/p`, `/portfolio`, `/news` 307 về `/login`; `GET`/`POST` API 401 |
| PB6 | Chưa chạy trên browser | Đã khoá bằng test route và test service (link cũ 404, publish lại ra token mới) |
| PB7 | Chưa chạy | Test `loadPublicNewsItem` khoá trường hợp bài bị bỏ qua → 404 |
| PB8 | Chưa chạy trên browser | Đã khoá bằng test cascade trong `tests/route/publication-service.test.ts` và kiểm bằng `PrismaLibSQL` trên file DB tạm |
| PB9 | Pass | 375px: `scrollWidth <= innerWidth` |
| PB10 | Chưa chạy | Cần môi trường đã deploy |
| PB11 | Chưa chạy | Chờ Owner chạy trên Turso |

Ghi chú môi trường (lỗi có sẵn, không thuộc case nào ở trên):
- `prisma/dev.db` đang được git track nhưng thiếu `NewsItem.dismissedAt`/`archivedAt`, nên `/news` lỗi P2022 nếu chạy thẳng trên file đó.
- CSS do dev server Turbopack compile thiếu các rule `tinder-*`, `news-reader-content-stack`, `pwa-welcome`, nên Reader bị `.tinder-card-veil` (đỏ, `pointer-events: none`) che kín. Nút vẫn bấm được.
- Visitor mở `/p/` sinh 1 request `GET /api/roadmap-assistant/me` → 401 từ component global của root layout (giống `/login`), không lộ dữ liệu.

## News · Lưu trữ và Đã bỏ qua (2026-12-15)

Chưa chạy. Tạo Publication rồi bỏ qua, kiểm tra 404 và hai lựa chọn giữ hoặc thu hồi link khi khôi phục. Undo không phục hồi token đã thu hồi.

## Publication · Agent đọc link và Lesson trên mobile (2026-12-22)

Môi trường: `next dev` cổng 3334, DB SQLite tạm (`prisma/test.db.agent-read`, seed 1 Lesson, đã xoá sau khi chạy), `TURSO_*` để trống. Trên `4b269bb` + working tree chưa commit. Trình duyệt trong app Claude, `curl`, và `cgent-mcp` bản build qua stdio.

| ID | Kết quả | Ghi chú |
|---|---|---|
| PB12 | Pass | 375px: có badge trạng thái và Publish; không có menu sửa/xoá, không đổi được trạng thái. Sau Publish có Copy link / Thu hồi. Clipboard bị chặn trong pane nên toast hiện link |
| PB13 | Pass | Local: `.md` và `Accept: text/markdown` trả 200 cho Visitor, thu hồi xong cả hai trả 404. Production (`121ed0a`, một link News Item): cả hai trả 200 `text/markdown`, `Accept: text/html` vẫn ra HTML, API đổi token không key trả 401. Chưa thử thu hồi trên production |
| PB14 | Pass | `Accept` của Chrome và `*/*` trả HTML; có `link rel="alternate"` (href dùng domain production theo `metadataBase`) |
| PB15 | Pass (một phần) | Gọi thẳng `cgent_read_publication` qua stdio: trả đúng Lesson; link đã thu hồi trả lỗi. Chưa kiểm việc agent tự chọn tool khi dán link |

## Publication · Topic và Section (2026-12-22)

Môi trường: `next dev` cổng 3334, DB SQLite tạm (schema từ fixture, seed 1 Topic, 2 Section, 3 Lesson, đã xoá sau khi chạy), `TURSO_*` để trống, `DEV_OWNER_BYPASS=true`. Trên `d2e1c7f` + working tree chưa commit. Trình duyệt trong app Claude, `curl`, `cgent-mcp` bản build qua stdio.

| ID | Kết quả | Ghi chú |
|---|---|---|
| PB16 | Pass | Hỏi xác nhận kèm số bài có nội dung; có Copy link / Thu hồi, tải lại vẫn còn. Clipboard bị chặn trong pane nên toast hiện link |
| PB17 | Pass | Link mục lục chỉ có bài của Section, thứ tự Section không đổi |
| PB18 | Pass (một phần) | Trang mục lục và bài con đọc được, bài chưa có nội dung không hiện. Chạy với Owner bypass; quyền Visitor của `/p/` dựa trên middleware đã kiểm ở PB13, chưa chạy lại |
| PB19 | Chưa chạy trên browser | Đã khoá bằng test `tests/route/publication-topic.test.ts` ("opens only Lessons inside the link's scope") |
| PB20 | Pass | 375px: detail Lesson có dòng báo đang công khai qua link của Topic |
