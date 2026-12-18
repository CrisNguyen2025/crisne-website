# Sơ đồ Mermaid trong Lesson

Phạm vi: code block ngôn ngữ `mermaid` trong nội dung Lesson hiện thành sơ đồ SVG trên trang đọc của Owner và trên Publication link `/p/<token>`. Agent viết sơ đồ qua CGent MCP theo editorial contract (mục 1.5). Không đổi schema, không sửa `sanitizeDangerousHtml`.

File liên quan: `components/roadmap/MermaidDiagrams.tsx`, `components/roadmap/LessonEditorialReader.tsx`, `components/publication/PublicLessonBody.tsx`, `components/publication/PublicLessonView.tsx`, `app/styles/globals.css` (`.mermaid-diagram`), `packages/cgent-mcp/src/markdown.ts`, `packages/cgent-mcp/src/editorial-contract.ts`, dependency `mermaid@13.0.0`.

Dữ liệu mẫu (Topic `python`, Turso thật, ghi qua `cgent_save_lesson` ngày 2026-12-18):
- `/python/module-package-import-system-kien-truc-service-python`: flowchart, mục "Cơ chế hoạt động" > "4. Sơ đồ luồng xử lý `import pkg.mod`".
- `/python/oop-trong-python-class-ke-thua-mro-c3-abc`: classDiagram, mục "Ví dụ & Áp dụng thực tế".
- `/python/asyncio-cot-loi-event-loop-taskgroup-semaphore-cancellation`: sequenceDiagram, mục "Cơ chế hoạt động" > "4. Sơ đồ `TaskGroup`...".

Điều kiện: `yarn dev` (3334) với `DEV_OWNER_BYPASS=true`. Global yarn phải là bản Corepack (`corepack enable`), nếu không `yarn dev` báo lỗi `packageManager`.

## Case

| ID | Bước | Kỳ vọng |
|---|---|---|
| MD1 | Mở 3 bài mẫu ở trên | Mỗi bài có 1 sơ đồ ngay sau đoạn văn giới thiệu; code block gốc bị ẩn; console không lỗi |
| MD2 | Đổi theme light ↔ dark bằng nút theme | Sơ đồ vẽ lại theo theme mới, không nhân đôi sơ đồ |
| MD3 | Mở bài không có sơ đồ, xem tab Network | Không tải chunk `mermaid` nào |
| MD4 | Sửa một bài mẫu trên web (Lexical), đổi một chữ ngoài sơ đồ rồi lưu | Sau khi lưu sơ đồ vẫn hiện; HTML lưu có `<pre ... data-language="mermaid">` |
| MD5 | Ghi một sơ đồ sai cú pháp vào bài test (`QA Sandbox`) | Code block vẫn hiện dạng code, trang không vỡ |
| MD6 | Publish một bài mẫu, mở `/p/<token>` ở cửa sổ ẩn danh | Sơ đồ hiện như trang Owner |
| MD7 | Bề rộng 375px | Sơ đồ rộng cuộn ngang trong khung, trang không cuộn ngang |
| MD8 | Render 3 sơ đồ mẫu và 1 sơ đồ hỏng bằng `mermaid.render` trong Node, `securityLevel: "strict"` | 3 sơ đồ OK, SVG không có `<script>` hay thuộc tính `on*`; sơ đồ hỏng ném `MermaidError` mã `SYNTAX` |

## Ghi kết quả

### Lần chạy 1: 2026-12-18 (chưa commit, trên `1bc8754`)

Môi trường: macOS, Node của máy, Turso thật qua CGent MCP. Preview của Claude Code không khởi động được `yarn dev` (global yarn 1.22, chưa `corepack enable`; macOS chặn quyền đọc thư mục Desktop của tiến trình preview).

| ID | Kết quả | Ghi chú |
|---|---|---|
| MD1 | Không test được | Không chạy được dev server trong phiên |
| MD2 | Không test được | Như trên |
| MD3 | Không test được | Như trên |
| MD4 | Không test được | Chiều Markdown ↔ HTML Lexical đã khoá bằng unit test `tests/unit/cgent-mcp-server.test.ts` ("keeps a code block's language across the Lexical editor...") |
| MD5 | Không test được | Nhánh lỗi cú pháp đã kiểm ở MD8 |
| MD6 | Không test được | Như MD1 |
| MD7 | Không test được | Như MD1 |
| MD8 | Pass | `flowchart-v2`, `classDiagram`, `sequence` render OK, 0 warning; sơ đồ hỏng ném `SYNTAX` |

Đọc lại bài asyncio bằng `cgent_get_lesson`: khối ` ```mermaid ` nằm đúng cuối mục "Cơ chế hoạt động", các mục khác giữ nguyên.

### Lần chạy 2: 2026-12-18 (chưa commit, trên `1bc8754`), thay cho MD1–MD7 của lần 1

Môi trường: `corepack yarn dev` (3334) qua cấu hình preview `dev-corepack` (`/opt/homebrew/bin/yarn` 1.22 đứng trước shim Corepack trong PATH nên cấu hình `dev` vẫn lỗi), Turso thật, Owner bypass. Trình duyệt pane của Claude Code. MD4, MD5 chạy trên bài `qa-sandbox/qa-mermaid` (Topic test `QA Sandbox`).

| ID | Kết quả | Ghi chú |
|---|---|---|
| MD1 | Pass | 3 bài Python đều có 1 `figure.mermaid-diagram` (flowchart, classDiagram, sequence), `<pre>` gốc `hidden`, `<title>` lấy từ `accTitle`, console không lỗi. Flowchart dọc của bài Import cao khoảng 1100px |
| MD2 | Pass | Theme `system`, đổi `prefers-color-scheme` sang dark ngay trên trang: actor fill đổi `rgb(238,238,238)` → `rgb(35,37,74)`, vẫn 1 sơ đồ |
| MD3 | Pass | Bài asyncio tải 5 chunk `@mermaid-js`; bài Closure (không sơ đồ) tải 0 |
| MD4 | Pass | Sửa đoạn văn trong Lexical rồi lưu: HTML thành `<pre data-language="mermaid">` không còn `<code>`; tải lại vẫn 1 sơ đồ; `cgent_get_lesson` vẫn ra ` ```mermaid ` cho cả 2 block. Editor nhận đúng ngôn ngữ `mermaid` khi mở |
| MD5 | Pass | Block `flowchart TD / A -->` giữ dạng code, không chèn SVG lỗi vào `body`, console sạch |
| MD6 | Pass | Publish `qa-mermaid`, mở `/p/<token>`: 1 sơ đồ, block hỏng giữ dạng code, console sạch. `curl` không cookie trả 200; chưa mở bằng cửa sổ ẩn danh. Thu hồi xong link trả 404. Đã xoá Topic `QA Sandbox` |
| MD7 | Pass sau khi sửa | Lần đầu Fail (lỗi 1). Sau khi sửa: SVG giữ 658px, `figure` cuộn ngang (`scrollWidth` 682 > 343), trang rộng đúng 375px. Desktop 1280px vẫn vừa cột (SVG 694px, không cuộn) |

Đọc thẳng DOM bài Import: code block trong mục đã ghi lại có `data-language` (`text`, `mermaid`), block `python` ở mục khác chưa có, đúng như dự kiến.

**Lỗi tìm thấy**

1. MD7: Mermaid co SVG theo bề rộng cột (`width="100%"`), sequence diagram rộng 1097px bị co còn 317px trên màn 375px, chữ khoảng 5px, khung không cuộn ngang như plan. Đã sửa trong `components/roadmap/MermaidDiagrams.tsx` (`keepReadableWidth`, `MIN_DIAGRAM_SCALE = 0.6`): SVG không co dưới 60% kích thước gốc, phần thừa cuộn trong `figure`. Chưa có unit test (cần DOM layout thật).

### Ghi chú lần 1

Lượt ghi đầu chạy trên process MCP cũ (nạp `dist` trước khi sửa) nên HTML chưa có `data-language`. Sau khi reconnect MCP, đã ghi lại 3 mục chứa sơ đồ bằng `writeMode: "replace_h2"` với nguyên văn nội dung (không bài nào có Provenance). Chạy `markdownToLessonHtml` trong `packages/cgent-mcp/dist` cho ra `<pre data-language="mermaid">`; HTML thô trong DB chưa đọc trực tiếp (cần admin key), sẽ thấy ở case MD4.
