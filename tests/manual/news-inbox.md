# Feed Ingestion: hộp chờ xử lý (bố cục A+B) và luồng thêm link

Phạm vi: `/news` (ADR-0019, TASK-owner-only-news-001: inbox về lại `/news`, `/feed-ingestion` redirect sang; mở rộng vòng đời `Chờ xử lý / Đã lưu / Lưu trữ / Đã bỏ qua / Tất cả`, Process tuần Flow 2+ và bottom bar 50/50 theo `.handoff/PLAN-news-weekly-process.md`).

File liên quan: `components/news/NewsFeedClient.tsx`, `NewsCard.tsx`, `NewsCompactCard.tsx`, `NewsReaderPanel.tsx`, `NewsDecisionBar.tsx`, `ProcessNewsSheet.tsx`, `lib/news/queries.ts`, `lib/news/purge.ts`, `lib/news/schemas.ts`, `lib/news/paths.ts`. Quick share (N22–N26): `app/manifest.ts`, `public/sw.js`, `app/(news)/share/quick/route.ts`, `components/news/ShareTargetClient.tsx`, `middleware.ts`.

## Case

| ID | Bước | Kỳ vọng |
|---|---|---|
| N1 | Mở `/news` ở 1280px | Danh sách 520px bên trái, panel bài đầu tiên bên phải, bottom bar quyết định ở đáy panel, không cuộn ngang |
| N2 | Trong panel bấm Lưu | PATCH `{ isSaved: true }`, bài sang tab Đã lưu, panel tự chuyển sang bài kế |
| N3 | Tab Đã lưu → Xoá (xác nhận 2 nhịp) | Nhịp 1 đổi nút thành "Xác nhận xoá?" (tự reset sau 4s nếu không bấm); nhịp 2 gọi `DELETE /api/news/<id>` và chuyển bài kế |
| N4 | Mở `/news` ở 375px, chạm một bài | Danh sách ẩn, reader có nút đóng `✕`; toolbar trên chỉ giữ "Mở nguồn gốc"; bottom bar chia đều 50/50 `[Lưu / Đã lưu]` + `[Xoá]` vừa 1 hàng, không còn nút "Đưa vào Lesson" ở toolbar hay "Đưa lại Chờ xử lý" |
| N5 | Thêm link `https://www.tiktok.com/@hudesign/video/7709495044721462536?is_from_webapp=1&sender_device=pc` | `/api/ingest` 202; bài hiện đầu danh sách với nhãn Trong hàng đợi → Đang tóm tắt; dải "1 link đang được tóm tắt"; xong thì có tiêu đề, TL;DR, ý chính, tag |
| N6 | Bấm Lưu ngay khi vừa mở bài (trong 3s đầu) | Nút không bị khoá vì auto-read |
| N11 | Mở `/feed-ingestion?view=saved` và `/feed-ingestion/sources` | 308 sang `/news?view=saved` và `/news/sources`, giữ query |
| N12 | Mở `/news`, `/news/sources`, `/news/<slug-bất-kỳ>` khi chưa đăng nhập (cửa sổ ẩn danh) | 307 về `/login?callbackUrl=<đường dẫn>`, không còn trang tin công khai |
| N13 | Reader của một bài `ready` (cũ: có Đưa vào Lesson trên toolbar) | Không còn nút "Public"/"Đang public"; toolbar trên chỉ còn "Mở nguồn gốc" (+ chip Lesson nếu đang ở Lưu trữ); đưa vào Lesson chuyển sang "Process tuần" trong Đã lưu |
| N14 | Shortcut PWA (cài lại app trên Android) "Feed Ingestion" và "RSS Sources" | Mở đúng `/news` và `/news/sources` |
| N15 | Thêm link bài ảnh TikTok `https://www.tiktok.com/@trihuynh.dev2026/photo/7712881150922247445`, sau đó chạy lại với "Đọc sâu" (`forceDeep`) | Lần đầu: `extractionMethod` là `description` (caption 1051 ký tự), có tiêu đề, TL;DR, ý chính, tag, không còn lỗi `Unsupported URL`. Đọc sâu: `vision`, nội dung có chữ đọc từ slide ("Ảnh 1: ..."). Không lấy được ảnh thì lỗi có tiền tố `[PHOTO_POST]` (TASK-tiktok-photo-post-001) |
| N16 | Mở một bài đang lỗi (`partial`/`failed`, có dòng lỗi đỏ) trong panel đọc, bấm Thử lại | Nút nằm dưới dòng lỗi, đổi thành "Đang gửi lại" và bị khoá khi đang gửi; `POST /api/news/<id>/reingest` body `{"forceDeep":false}` trả 202; không hiện toast thành công; bài chuyển sang Trong hàng đợi → Đang tóm tắt. Bài `ready` không có lỗi thì không hiện nút |
| N17 | Trên mobile `390×844`, mở view `Đã bỏ qua` → mở một bài, bấm `Lưu` ở bottom bar 50/50 | `PATCH /api/news/<id>` `{ isSaved: true, reviewStatus: "published" }` (xoá `dismissedAt`), bài nhảy thẳng sang `Đã lưu`; card trong `Đã bỏ qua` trước khi bấm có pill đếm ngược 14 ngày |
| N18 | Ở view `Đã lưu`, bấm `Process tuần` → Bước 1 bấm `Cbot gợi ý nhóm`, chọn 1 bài `Archive-only` → bấm `Lưu trữ (1)` → chỉnh tóm tắt → `Đẩy vào Lưu trữ` | `POST /api/news/archive` đóng dấu `archivedAt` + `compactSummary`; bài chuyển từ `Đã lưu` sang `Lưu trữ` dạng `NewsCompactCard` kèm `#tag · Tham khảo`, không tạo Lesson/KnowledgeRelation |
| N19 | Ở view `Đã lưu`, mở `Process tuần` → chọn 2 bài `ready` → `Chép lệnh cgent (2)` (hoặc `Gắn bản thô vào Lesson (0 LLM)` → chọn Topic/Section/Tiêu đề, gắn chip `relates`, bấm `Chốt bản thô → Lesson`) | `Chép lệnh cgent` chép prompt kèm ID để dán Coding Agent (`cgent` MCP, `0` LLM server); luồng gắn thô gọi `POST /api/news/process-batch` tạo/nối Lesson + ghi Provenance + `KnowledgeRelation` + đóng dấu `archivedAt` mà không gọi `/api/news/draft-lesson` |
| N20 | Mở 1 bài từ `Lưu trữ` (`savedArchived`) ở 390px, kiểm tra bottom bar | Toolbar hiện pill Lesson liên kết; bottom bar 50/50 hiện `[Đưa lại Đã lưu]` + `[Xoá]`; bấm `Đưa lại Đã lưu` gửi `{ isArchived: false }` đưa bài về lại `Đã lưu` |
| N21 | Cron purge 14 ngày (`GET/POST /api/news/cron` với `CRON_SECRET`, không có `sourceId`) | Các bài `dismissed` có `dismissedAt <= now - 14d` bị xoá hẳn kèm ghi `NewsDismissedTombstone` 90 ngày; RSS cron chạy lại không kéo lại URL đã purge, nhưng dán link thủ công vẫn nhận lại |
| N22 | Android thật, PWA cài qua Chrome (đã gỡ cài lại hoặc chờ Chrome cập nhật manifest): TikTok → Share → Khác → Crisne News | Không có màn chào; sheet nhỏ "Đang lưu…" → ✓ "Đã lưu" trong ~1s; cửa sổ tự đóng về TikTok, hoặc hiện "Đã xong · vuốt Back để quay lại" và 1 lần Back về đúng video; bài có ở `/news` với origin `share` |
| N23 | Như N22 nhưng vuốt Back ngay khi sheet vừa hiện (chưa thấy ✓) | Vẫn về TikTok; bài vẫn vào `/news` (request chạy tiếp trong service worker) |
| N24 | Bật chế độ máy bay → share như N22 → tắt chế độ máy bay | Sheet báo "Đã giữ link · sẽ tự gửi lại khi có mạng" rồi đóng; có mạng lại thì bài tự xuất hiện ở `/news` (Background Sync) |
| N25 | Share lại đúng link vừa lưu | "Đã có trong News", không tạo bài trùng |
| N26 | Đăng xuất trên PWA rồi share | Sheet báo "Cần đăng nhập" kèm nút; đăng nhập xong quay về `/share?url=...` và lưu được bài |
| N27 | Share video TikTok từ kênh chưa theo dõi (link chuẩn hoặc `vt.tiktok.com` / `tiktok.com/t/...`) → chọn `Chỉ video này` | Auto-close tạm dừng cho tới khi chọn; bấm `Chỉ video này` đóng ngay, video có trong `/news`, không tạo thêm `News Source` |
| N28 | Share video TikTok từ kênh chưa theo dõi rồi chọn cả kênh | Tạo nguồn quét metadata với mốc crawlSince. Quét ngay bỏ qua video cũ và ghim trước mốc. |
| N29 | Share lại từ kênh đang bật, sau đó quét video mới | Share nhận diện đã theo dõi. Video mới do cron tạo không có job tóm tắt. |
| N30 | Mở Lưu trữ, ghim bài, sửa bản rút gọn rồi lọc Đã ghim và reload | Bài vẫn ghim, đúng bản rút gọn, tóm tắt gốc được giữ |
| N31 | Đã bỏ qua trên mobile, gia hạn rồi Lưu và Hoàn tác | Mốc xoá tăng 14 ngày, về Saved rồi Dismissed, giữ hạn đã tăng |
| N32 | Lưu trữ trên mobile, Đưa lại Đã lưu và Hoàn tác | Bài còn lưu, ngày archive trở về đúng mốc cũ |
| N33 | Chọn nhiều trong Archive đã lọc, mở Hỏi Cbot | Hiện đúng các nguồn đã chọn trước khi gửi |
| N34 | Dọn tất cả khi có 2 bài, huỷ tại bước xác nhận | Hiện đúng số bài và số liên kết, huỷ giữ nguyên cả hai |
| N35 | Chọn Đưa vào Lesson từ menu một bài Lưu trữ, huỷ bằng Escape rồi mở Nguồn tin trong Đã bỏ qua | Sheet có đúng một nguồn, bài giữ mốc lưu trữ và bảng 30 ngày mở được |
| N36 | Mở tin cron chưa phân tích, chép lệnh, ghi qua MCP và tải lại trên desktop. Mở tin khác trên mobile | Đúng ID, bài đã ghi hiện ready, mobile có thao tác trích xuất riêng |
| N37 | Trên mobile `360×800` và `375×812`, bấm nút RSS ở header, đóng sheet rồi mở ô tìm kiếm. Xem lại ở `1280×800` | Mở đúng sheet `Quản lý nguồn RSS & Cron`, không tràn ngang. Nút RSS ẩn khi ô tìm kiếm đang mở (`< sm`) và ẩn trên `lg` |
| N38 | Trên trình duyệt desktop, mở một bài ở khung hẹp (`800px`, drawer) rồi bấm `→`, `→`, `←`. Lặp lại `←` ở `1300px` | `→` sang bài kế, `←` về bài trước, bộ đếm `n/tổng` đổi theo; dừng ở bài đầu/cuối. Không chuyển bài khi đang gõ, đang mở menu hoặc dialog |

## Ghi kết quả

### Lần chạy 2026-12-21 · thay đổi cục bộ trên `d68fb69`

Browser pane của Claude Code, Next.js dev cổng 3334, SQLite riêng với 3 bài mẫu.

| Case | Kết quả | Bằng chứng |
|---|---|---|
| N38 | Pass | 800px: bài 3 → 2 → 1 → 2, bộ đếm `2/3`; 1300px: `←` từ bài 2 về bài 3, bộ đếm `1/3`. Phần chặn (gõ, menu, dialog, bài đầu/cuối) kiểm bằng `tests/unit/news-mobile-swipe-drawer.test.tsx` |

### Lần chạy 2026-12-17 · thay đổi cục bộ trên `d2dd7e2`

Browser pane của Claude Code, Next.js dev cổng 3334, SQLite rỗng riêng tạo từ `prisma/init-turso.sql`.

| Case | Kết quả | Bằng chứng |
|---|---|---|
| N37 | Fail rồi Pass | Lượt đầu ở 360px, khi worker offline, ô nhập chỉ còn 40px vì nút RSS chiếm chỗ. Đã ẩn nút RSS khi ô tìm kiếm mở, đo lại ô nhập 124px (worker không báo offline ở lượt này), `scrollWidth=360`. Sheet mở đúng ở 360 và 375px. Nút ẩn ở 1280px. Chưa thử trên điện thoại thật. |

### Lần chạy 2026-12-16 · thay đổi cục bộ trên `c8849cb`

Chrome headless qua Playwright, Next.js dev 3489 với Owner dev, SQLite mẫu riêng, cgent MCP stdio. Không gọi provider hoặc R2 thật.

| Case | Kết quả | Bằng chứng |
|---|---|---|
| N36 | Pass sau sửa cảnh báo | 1280×800 chép đúng ID. MCP list trả 2 tin chờ. process_news_batch ghi 1 tin, truy vấn agent_processed và reload cùng hiện ready. 390×844 thấy Chỉ trích xuất. Lượt đầu cảnh báo trùng key, đã tách key cho thao tác Agent. Chạy lại với agent3 không còn cảnh báo. Test hồi quy trong tests/unit/news-feed-ui.test.tsx và tests/route/news-agent.test.ts. |


### Lần chạy 2026-12-15 · thay đổi cục bộ trên `0fad22b`

Chrome headless qua Playwright, Next.js dev cổng 3489, Owner dev trên SQLite riêng có dữ liệu mẫu. Không gọi LLM. Lần khởi động đầu thiếu auth.ts và SDK trong bản sao tạm, đã bổ sung trước khi kiểm tra UI.

| Case | Kết quả | Bằng chứng |
|---|---|---|
| N30 | Pass | Desktop 1280×800, API GET bài trả pinned=true và compactSummary mới. Reload shelf=pinned còn đúng news-1. |
| N31, N17 | Fail rồi Pass | 390×844 ban đầu thiếu nút Lưu, lần kế tiếp drawer che toast. Đã hiện thanh quyết định cho hai view và đặt drawer dưới toast. Chạy lại thấy API trả hạn mới, isSaved=true sau Lưu và reviewStatus=dismissed sau Hoàn tác. |
| N32 | Pass | Mobile, GET sau chuyển có isSaved=true và archivedAt=null. Undo khôi phục mốc 2026-12-15T10:02:58.243Z. |
| N33 | Pass | Chọn tất cả sau khi lọc Đã ghim, sheet hiển thị đúng một liên kết nguồn news-1. Chưa đánh giá câu trả lời live. |
| N34 | Pass | Preview báo 2 bài, 0 Publication và 0 Provenance. GET sau khi huỷ vẫn trả 2 bài. |
| N35 | Pass | Desktop 1280×800. Sau timeout khởi động và selector menuitem không khớp Chrome có native focusgroup, chọn theo chữ. Sheet hiện 1 bài nguồn và 1 ý. Escape giữ nguyên archivedAt qua GET. Mở được Nguồn tin · 30 ngày. Chưa tạo Lesson thật. |


### Lần chạy 2026-12-06 (chưa commit, trên `148f4f0`, Mobile Bottom Status Pill Dock Option A & Bong bóng Công cụ xếp dọc)

Môi trường: `yarn dev` cổng 3334 (`DEV_OWNER_BYPASS=true`), Browser Subagent của Antigravity (`390×844`, `375×667`, `360×800` mobile & `1280×800` desktop). Chỉ kiểm tra UI/tương tác không ghi DB mới.

| ID / Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| Mobile Header & Ẩn Rail dọc (`390×844` & `360×800`) | Pass | `NewsLeftSidebar` và dropdown `Đang xem:` ẩn trên `< lg`; không tràn ngang; đã khử khoảng trống `gap-2.5` bên phải ô tìm kiếm khi `ENABLE_DESIGN_SWITCHER = false` |
| Bottom Status Pill Dock Option A (`360×800` & `390×844`) | Pass | Chuyển qua đủ 5 tab (`Chờ xử lý`, `Đã lưu`, `Lưu trữ`, `Đã bỏ qua`, `Tất cả`): `aria-current="page"` và `?view=...` đồng bộ, cả 5 nút nằm gọn trong pill (`x: 17..334px <= 351px`), nhãn đang chọn không bị cắt chữ ở `360px` |
| Đệm cuộn cuối danh sách (`390×844`, 58 bài) | Pass | `.news-feed-scroll-area` (`pb: calc(8.5rem + safe-area)`) giúp đáy bài cuối (`y = 708px`) nằm cao hơn bong bóng `Công cụ` (`y = 716px`) và Bottom Pill Dock (`y = 774px`) |
| Bong bóng `Công cụ` (chạm, nhấn đè–lướt–nhả, kéo cạnh & đảo chiều đỉnh) | Pass | Chạm mở/đóng menu xếp dọc (`Thêm link` sát ngón tay nhất → `Bộ lọc` → `RSS & Cron` → `Worker`), chạm scrim đóng menu không mở nhầm card dưới; nhấn đè ~230ms bung menu ngay khi giữ tay, lướt sang `Bộ lọc` (`scale-105`) và nhả mở đúng `NewsFilterSheet` đồng thời ẩn bong bóng; kéo sang mép trái neo `left: 12px`, kéo sát đỉnh (`y = 64`) menu tự bung xuống (`menu.y = 118 > bubble.bottom = 108`). Khoá bằng unit test `tests/unit/news-mobile-nav.test.tsx` |
| Mobile Reader Drawer (`375×667`) & Desktop (`1280×800`) | Pass | Mở bài đọc ẩn hoàn toàn bong bóng và không đè lên thanh đáy `[Lưu] / [Xoá]`, bấm `✕` khôi phục lại cả hai; ở `1280×800` giữ nguyên `NewsLeftSidebar` (`52×739`) + pill header, ẩn Bottom Dock và bong bóng mobile |

### Lần chạy 2026-11-29 (chưa commit, nhánh `feat/pwa-quick-share` từ `f1d4628`, quick share PWA qua service worker)

Môi trường: `npm run dev` cổng 3334 (`DEV_OWNER_BYPASS=true`, DB Turso nên không share link hợp lệ để tránh tạo bài thật), Browser pane của Claude Code (desktop và `375×812`), `curl`. Chưa có Android thật.

| ID / Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| Service worker bắt POST `/share/quick` | Pass | Form multipart giả lập share với `text="Xem nè http://localhost/private-test"`: trang tĩnh "Lưu vào News" hiện, không tải script `_next`; link tách từ `text`; gọi `/api/ingest` thật, server từ chối → "Chưa lưu được · Domain \"localhost\" chưa nằm trong whitelist." |
| Share không có link (`375×812`) | Pass | "Không thấy link", không gọi API |
| Fallback không có service worker | Pass | `curl` POST multipart `/share/quick` không cookie → 303 `/share?title=Test&text=...`; `GET /share/quick/status` không có SW → 404 |
| N22–N26 | Chưa chạy | Cần Android thật và deploy lên production |

### Lần chạy 2026-11-28 (lượt 2 — chưa commit, trên `7dbb8d2`, Opt2 Nguồn RSS, Drawer Đưa vào Lesson & Mobile Spacing Sync)

Môi trường: `yarn next dev -p 3334` (`DEV_OWNER_BYPASS=true`), Playwright MCP (`390×844`, `375×667` mobile & `1280×800` desktop). Chỉ kiểm tra UI/layout không ghi DB mới.

| ID / Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| Brand, Rail & Spacing (`/news` 390×844 & 375×667) | Pass | `NewsLogo` mới, rail trái `w-15` (`60px`) cân nút tròn/capsule + hit-area `pointer-coarse`, đồng bộ lề ngang `px-4` (`16px`), `NewsActiveFilterStrip` (`pl-3 pr-4` + `border-l-4`) thẳng trục dọc `NewsCard`, `NewsReaderPanel` toolbar (`Mở nguồn gốc`, `Đưa vào Lesson`, `Xoá`) vừa 1 hàng ở `375px` (`allSameRow: true`), `QuickPasteDialog` đồng bộ `px-4` |
| Opt2 Nguồn RSS & Cron (`SourcesManagerSheet`) | Pass | 2 tab `Danh sách (N) \| + Thêm mới`, thẻ nguồn gọn với nút `History` collapse tại card, ẩn thanh đáy thừa khi bài đã lưu (`NewsDecisionBar` giữ nút `Đã lưu`), mở `AddToLessonSheet` dạng right drawer swipe-to-close |
| Lesson mobile & Skeleton (`375×667`) | Pass | `LectureShell` đồng bộ `pt-6` & `pb-[calc(9.5rem+env(safe-area-inset-bottom))]` tránh chồng lên `Mục lục` / `Abot` (`pagerClearsBubble: true`, `pagerClearsAbot: true`), `Abot` căn `right-4` trên mobile; `RelatedLessons` chỉ hiện Skeleton khi `relatedLessonCount > 0` |

### Lần chạy 2026-11-28 (chưa commit, trên `7dbb8d2`, News Mobile Refactor Phase 0–4 — đã được thay thế ở lượt 2 cho phần mobile spacing)

Môi trường: `yarn next dev -p 3334` (`DEV_OWNER_BYPASS=true`), Playwright MCP (`390×844` mobile & `1280×800` desktop). Chỉ kiểm tra UI/layout không ghi DB mới.

| ID / Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| N1 (1280×800) | Pass | Header E (`Cris News` + nút lọc + `+ Thêm link` + `⋯`), segmented tab icon (`62 / 1 / 10 / 73`) vừa 520px; cột đọc hiện bài, không cuộn ngang, 0 console error |
| N4 / Refactor mobile (390×844) | Pass | Header gọn (`h-12`), rail status dọc phải 4 nút (`Inbox / Đã lưu / Đã bỏ qua / Tất cả`), card `Mới` vs đã đọc rõ ràng; Bottom Sheet `Bộ lọc tin` mở mượt; reader có nút `✕`, edge-swipe `<=24px` về list, kéo phải thân bài nghiêng hiện stamp `BỎ QUA`, và double tap lưu tại chỗ |
| Phát hiện & đã sửa trong lần chạy | Pass sau sửa | Sửa lỗi Blink cắt rìa trái ~3px tiêu đề `line-clamp-2` khi đặt trực tiếp trên `<Button>` (chuyển `line-clamp-2` vào `<span>` con trong `NewsCard.tsx`), và cố định nút `Đóng bài đọc` góc trên phải (`NewsReaderPanel.tsx`) |

### Lần chạy 2026-11-23 (chưa commit, nhánh `feat/owner-only-news` @ `4a3a8a2` + working tree, TASK-owner-only-news-001)

Môi trường: `yarn dev` cổng 3334, `DEV_OWNER_BYPASS`, `TURSO_DATABASE_URL` để trống, SQLite copy trong scratchpad (đã `prisma db push`, 1 bài `ready` có `isPublic=1` để kiểm UI không còn hiện).

| ID | Kết quả | Ghi chú |
|---|---|---|
| N11 | Pass | `curl`: `/feed-ingestion?view=saved` → 308 `/news?view=saved`; `/feed-ingestion/sources` → 308 `/news/sources`; `/news`, `/news/sources` 200; `/news/<slug>` 404 |
| N12 | Chưa chạy (trình duyệt) | Server dùng `DEV_OWNER_BYPASS`. Đã khoá bằng test: `tests/route/middleware.test.ts` › "redirects signed-out requests for /news pages to /login" |
| N13 | Pass | Danh sách không có badge Public; reader có "Mở nguồn gốc", "Đưa vào Lesson", "Xoá", không có "Public"/"Đang public" |
| N14 | Chưa chạy | Cần Android thật |

### Lần chạy 2026-11-22 (chưa commit, nhánh `feat/news-ingest-phase-1` @ `a968b26` + working tree)

Môi trường: `yarn dev` cổng 3334, `DEV_OWNER_BYPASS`, worker `news_worker` cổng 8001, trình duyệt trong app Claude.

| ID | Kết quả | Ghi chú |
|---|---|---|
| N1 | Pass | Đo bằng JS: `scrollWidth <= innerWidth`, panel hiện bài đầu |
| N2 | Pass | Bài Grab sang Để sau (Chờ xử lý 3 → 2, Để sau 0 → 1), panel sang OpenMausBot |
| N3 | Pass | Số đếm về Chờ xử lý 3, Để sau 0 |
| N4 | Pass | Nút cao 36px (một hàng), không cuộn ngang |
| N5 | Pass | Ingest 202 sau 7,5s; worker `whisper`, `ready` sau khoảng 15s; tiêu đề "Mẹo thiết kế tinh tế: Tạo phân cấp thông tin và tăng độ tương phản chữ", 6 ý chính, 5 tag; dải đang tóm tắt tự tắt |
| N6 | Pass sau khi sửa | Lỗi 1 |

## Lỗi tìm thấy

1. Bấm Để sau trong 3s đầu bị bỏ qua vì PATCH auto-read khoá nút. Đã sửa: cập nhật đọc chạy nền (`isBackground`) trong `NewsFeedClient.tsx#applyItemUpdate`, chưa commit.
2. Tab chạy nền của trình duyệt không hydrate trang cho tới khi được đưa ra trước. Do trình duyệt hoãn, không phải lỗi code.

### Lần chạy 2026-11-22, lượt 2 (sau review của Dev, chưa commit)

Thay đổi: 3 tab Tất cả / Chờ xử lý / Đã xử lý, chỉ còn nút Bỏ qua, bỏ nút nhanh trên dòng, bấm cả dòng, Tag và Ghi chú sang cột phải, sửa mất data khi chuyển tab. Case N2, N3, N6 ở lượt 1 đã bị thay bằng N7–N10.

| ID | Bước | Kết quả | Ghi chú |
|---|---|---|---|
| N7 | Bấm vào giữa đoạn TL;DR của một dòng | Pass | `elementFromPoint` trúng nút phủ cả dòng, panel mở đúng bài |
| N8 | Chuyển tab liên tục 7 lần (cách nhau 150ms), dừng ở Đã xử lý | Pass | Danh sách chỉ còn bài của Đã xử lý, URL `?view=done` |
| N9 | Panel ở 1440 / 1280 / 375px | Pass | Cột phải 240px ở 1440 và 1280 (cột nội dung 408px ở 1280); ở 375 Tag và Ghi chú xuống dưới; không cuộn ngang |
| N10 | Thanh quyết định và dòng danh sách | Pass | Thanh chỉ có Bỏ qua; mỗi dòng có đúng 1 nút (nút phủ cả dòng) |

Lỗi 3: chuyển tab đôi khi hiện danh sách của tab cũ. Nguyên nhân: polling, refresh sau mỗi thao tác và effect đổi tab cùng `setData` với bộ lọc lúc bắt đầu, response chậm (Turso khoảng 2s) đè tab mới. Đã sửa trong `NewsFeedClient.tsx#loadFeed`, chưa commit; test: `tests/unit/news-feed-ui.test.tsx` › "keeps the new tab's list when a slow refresh of the old tab resolves later" (fail khi bỏ đoạn chặn).

---

## Kịch bản News Factory — Bước 2 (`0`-LLM) & Chép lệnh `cgent` (`ADR-0031`)

- **Trạng thái:** Chưa chạy (các case `NF1–NF5` của Bước 3 Bản nháp cũ đã **Superseded by ADR-0031** khi bỏ `/api/news/draft-lesson` trên Web UI).

| ID | Kịch bản | Kết quả | Ghi chú |
|---|---|---|---|
| NF1–NF5 | *(Ngừng sử dụng — Superseded by ADR-0031)* Wizard Bước 3 Bản nháp AI trên server | Không còn dùng | Thay bằng `Chép lệnh cgent` (Coding Agent + `replace_h2`) hoặc `Gắn bản thô vào Lesson (0 LLM)` ở Bước 2/2 |
| NF6 | Sau khi chốt bản thô hoặc chưng cất qua `cgent_distill_news_to_lesson`, mở trang Lesson kiểm tra `On this page` giữ nguyên `<h2>` anchor và Provenance Chip hiển thị đúng nguồn (mục cũ thay bởi `replace_h2` chuyển về *Nguồn tham khảo của bài*) | Chưa chạy | |
| NF7 | Reader của bài `Đã lưu`, `ready`, chưa lưu trữ: nhấn giữ nút `Đã lưu` 0,5s trên Android thật và iOS thật (iOS không có `contextmenu`), chuột phải trên desktop → menu `→ Đưa vào Lesson` / `Mở nguồn gốc`; thả tay không đổi trạng thái lưu, không hiện menu callout/chọn chữ của hệ điều hành. Chọn `→ Đưa vào Lesson` mở thẳng Bước 2/2 với đúng bài đó, `Quay lại` về Bước 1/2 bài đó đã tích. Chạm nhanh vẫn bỏ lưu như cũ; bài `processing` hoặc đã lưu trữ thì nhấn giữ không có menu | Chưa chạy | |

---

## Kịch bản nhấn ↓ hai lần để bỏ qua, ↑ hai lần để lưu tin (2026-12-23)

- **Môi trường:** dev local, DB tạm 3 tin, Owner bypass, Browser pane 1280px. Commit nền `2844b1d` + thay đổi chưa commit.
- Test tự động: `tests/unit/news-arrow-dismiss.test.tsx`.

| ID | Bước | Kết quả | Ghi chú |
|---|---|---|---|
| N31 | Mở một bài ở `/news`, nhấn `↓` một lần | Pass | Toast "Nhấn ↓ lần nữa để bỏ qua", bài cuộn 40px như cũ, không bị bỏ qua |
| N32 | Nhấn `↓` hai lần trong 1s | Pass | Bài bị bỏ qua, mở bài kế, toast "Đã bỏ qua tin" có nút Hoàn tác |
| N33 | Giữ phím `↓`; nhấn `↓` hai lần khi đang ở menu ⋯ hoặc ô ghi chú | Chưa chạy | Đã có unit test, chưa thử trên browser |
| N34 | Rộng 390px và 800px (bài mở trong drawer), nhấn `↓` hai lần | Pass | Trước đó Fail trên `3e02fed`: overlay của drawer `preventDefault()` phím mũi tên nên shortcut bỏ qua. Sửa trong `useNewsFeedShortcuts.ts`, chạy lại Pass (`3738096` + thay đổi chưa commit) |
| N35 | 390px và 1280px, nhấn `↑` hai lần trong 1s | Pass | Lần đầu hiện "Nhấn ↑ lần nữa để lưu"; lần hai lưu, mở bài kế, toast "Đã lưu tin" có Hoàn tác |
| N36 | 800px, tab Đã lưu, mở bài đã lưu, nhấn `↑` hai lần | Pass | Không bỏ lưu, không hiện nhắc |
| N37 | 390px, `↓` hai lần rồi `↑` hai lần, ghi lại mọi toast; sau đó nhấn `X` | Pass | Owner chọn tắt toast cho `↓↓`/`↑↑` (thay phần toast ở N31, N32, N35): bài vẫn bị bỏ qua / được lưu, 0 toast. `X` vẫn hiện "Đã bỏ qua tin" + Hoàn tác. Commit nền `44ae391` + thay đổi chưa commit |
