# CGent MCP Server (`packages/cgent-mcp`)

Thin `stdio` Model Context Protocol server cho phép các Coding Agent trên IDE (Claude Code, Antigravity, Cursor, Codex) của `Owner` đọc chuẩn cá nhân (`Owner Memory`, `Topic`, `Section`, `Lesson`, `/news`, MCP Resource `cgent://contracts/editorial`), kéo hàng đợi hành động (`/digest`, `/radar`, `contradicts`) và là mặt phẳng Ghi & Chưng cất chủ lực (`0` server LLM token, hỗ trợ `replace_h2` bảo toàn `Provenance` và `1 News -> N Lessons`) ngược về CGent qua Next.js Gateway (`ADR-0027`..`ADR-0031`).

## 1. Build

Từ thư mục gốc của repository:

```bash
yarn mcp:build
```

File thực thi ESM gọn nhẹ được sinh tại `packages/cgent-mcp/dist/index.js` (khởi động `< 80ms` qua `node`).

## 2. Cấu hình Global MCP trên máy Owner

Chỉ đặt ở cấu hình Global MCP cá nhân trên máy của `Owner` (ví dụ `~/.claude.json` hoặc `~/.gemini/antigravity/mcp_config.json`), **không** ghi khoá vào `.agents/adapter/mcp.json` của repo công khai:

```json
{
  "mcpServers": {
    "cgent": {
      "command": "node",
      "args": [
        "/duong-dan-tuyet-doi/crisne-website/packages/cgent-mcp/dist/index.js"
      ],
      "env": {
        "CGENT_BASE_URL": "https://<domain-cgent-production>",
        "CGENT_ADMIN_API_KEY": "<gia-tri-ADMIN_API_KEY>"
      }
    }
  }
}
```

## 3. Global Rule gợi ý cho Coding Agent (`~/.claude/CLAUDE.md` / Global Rules)

Thêm đoạn ngắn sau vào cấu hình hướng dẫn toàn cục trên máy cá nhân để mọi Coding Agent chủ động tuân thủ kho tri thức CGent khi làm việc ở bất kỳ dự án nào:

```markdown
## CGent Personal Knowledge Base (MCP `cgent`)

- Trước khi chốt kiến trúc, chọn thư viện hoặc viết pattern mới: gọi `cgent_get_owner_memories` và `cgent_search_knowledge` để tuân thủ quy ước và `Lesson` đã đúc kết của Owner.
- Khi được yêu cầu xem việc cần ôn tập / nâng cấp techstack: gọi `cgent_get_action_queue`.
- Khi đúc kết bài học mới từ IDE về CGent: dùng `cgent_save_lesson` ở chế độ `writeMode="append"` hoặc `"replace_h2"` (kèm `targetSectionH2` để viết lại sạch một mục) giúp bảo toàn `Provenance`, chỉ dùng `replace` khi Owner xác nhận rõ.
```

## 4. MCP Resource & Danh sách 23 Công cụ

- **Resource (`mimeType: "text/markdown"`):**
  - `cgent://contracts/editorial`: hợp đồng biên tập & tóm tắt chuẩn `Cbot` + `news-ingest-worker` (3 khung `## H2`, ngân sách `400-800` từ, quy tắc chống AI-slop, quy trình Coding Agent tự tổng hợp `existing_h2` / `replace_h2` / `new_h2` + `1 News -> N Lessons` ở `0` server LLM token, và các chốt chặn `validateLessonMarkdown`).
- **Read (`readOnlyHint: true`):**
  1. `cgent_get_owner_memories`: đọc `Owner Memory` theo vòng đời (`active` mặc định, `pending` Rovo gợi ý, `archived`, `all`) và nguồn (`explicit` | `auto`).
  2. `cgent_list_topics`: liệt kê danh mục `Topic` hoặc dàn ý `Section` + `Lesson` kèm `Lesson Status`.
  3. `cgent_search_knowledge`: tìm kiếm lai BM25 + Gemini 3072d qua `Cbot` (`/mcp/retrieve`), tự fallback sang từ khoá (`/api/v1/search`) khi Python đang ngủ.
  4. `cgent_get_lesson`: đọc toàn văn `Lesson` dạng Markdown sạch kèm `Provenance` và quan hệ `prerequisite` / `contradicts` / `relates`.
  5. `cgent_get_action_queue`: kéo bài đến hạn ôn `/digest`, bài `target`/`learning`, cảnh báo `contradicts` và khoảng trống `/radar`.
  6. `cgent_list_news`: duyệt danh sách `/news` (`inbox`, `saved`, `savedArchived`, `unread`, `queue`) hoặc đọc chi tiết `tldr`/`takeaways` của 1 `NewsItem` (đã lược bỏ `publicationToken`).
     - `cgent_read_publication`: nhận link `/p/<token>` của Owner, trả `targetType`, `targetId`, `updatedAt` và nội dung News Item hoặc Lesson gốc (link Topic/Section trả danh sách Lesson), không cần browser (chỉ đọc; publish/thu hồi vẫn không có trên MCP).
- **Change (`readOnlyHint: false`):** 7. `cgent_save_topic`: tạo mới hoặc đổi tên/cập nhật `Topic` (`title`, `description`, `isLocked`). 8. `cgent_delete_topic`: xoá `Topic` và toàn bộ `Lesson` bên trong (bắt buộc `confirmDelete = true`). 9. `cgent_manage_sections`: tạo mới, đổi tên, giải tán (không xoá `Lesson`) hoặc đổi thứ tự `Section` (`RoadmapSection`) và sắp xếp thứ tự `Lesson` trong `Topic`. 10. `cgent_save_lesson`: tạo mới hoặc cập nhật `Lesson` (kiểm tra `validateLessonMarkdown` chặn thẻ nội bộ/secret/placeholder/thiếu `H2` + cảnh báo AI-slop, chuẩn hoá `## H2` + Lexical `CalloutNode`, hỗ trợ chèn `append` theo `targetSectionH2`, viết lại gọn 1 mục bằng `writeMode = "replace_h2"` kèm `targetSectionH2` trong khi giữ nguyên các mục `H2` khác & `Provenance`, và bắt buộc `confirmOverwrite = true` khi chọn `replace`). 11. `cgent_update_lesson_status`: đổi nhanh `Lesson Status` (`target` | `learning` | `known`) và/hoặc ghi nhận kết quả ôn tập FSRS (`markReviewed`, `reviewOutcome`) không kích hoạt RAG re-index. 12. `cgent_delete_lesson`: xoá một hoặc nhiều `Lesson` theo `lessonId` / `lessonIds` (bắt buộc `confirmDelete = true`). 13. `cgent_manage_lesson_relation`: tạo/cập nhật, chốt trạng thái (`accepted` | `dismissed` | `pending_review`) hoặc gỡ quan hệ `prerequisite` | `contradicts` | `relates` giữa hai `Lesson`. 14. `cgent_save_owner_memory`: tạo mới `Owner Memory` (`3..300` ký tự, `source = "explicit"`), hoặc duyệt `pending -> active` (tự động archive `replacesMemoryId`), chỉnh sửa, lưu trữ (`status = "archived"`), khôi phục (`restoreReplacedId`) và xoá cứng (`action = "delete"`, `confirmDelete = true`). 15. `cgent_capture_news_url`: đẩy URL tài liệu / release note kèm `personalNote` và tối đa `5` tags vào hộp `/news`. Khi Coding Agent gửi kèm `tldr` + `takeaways` tự soạn (`ADR-0035`), worker chỉ trích xuất snapshot R2 và không gọi LLM; thiếu hai trường này thì worker tự tóm tắt như cũ. 16. `cgent_distill_news_to_lesson`: đối chiếu `NewsItem` với `Lesson` không dùng LLM server (`action = "match"` -> `/api/news/match-batch` vector/tag hoặc `matchMode = "keyword"`), phân loại nhanh hộp `/news` (`triage`), hoặc chưng cất `NewsItem` sẵn sàng vào `Lesson` qua bản nháp `draft` (hỗ trợ `existing_h2` | `replace_h2` | `new_h2`) do Coding Agent tự soạn (`useCbotDraft` mặc định `false`, `0` token server -> `/api/news/process-batch` sinh marker `<span data-provenance-ref>`, R2 snapshot bất biến và `savedArchived`).

## News qua Coding Agent

Sau khi cập nhật chạy `yarn mcp:build` và kết nối lại cgent. Dùng prompt `cgent-process-news`: mặc định `scope=staged`, chỉ xử lý bài đã **Lưu vào IDE**; thêm `scope=unprocessed` hoặc `failed` khi muốn quét tin cron. Có thể dán lệnh từ nút **Chép lệnh Agent** trong News.

1. Duyệt `cgent_list_news` với `view=all` và `agentState=unprocessed`, `failed` hoặc `agent_processed`. Lọc trước phân trang. Dùng `nextCursor` cho trang sau. Tin dismissed nằm ngoài ba bộ lọc này.
2. Đọc từng ID với `includeRawText=true`. Kiểm tra `rawTextSource` và `rawTextTruncated`. Đoạn feed có thể chỉ là mô tả. Nếu thiếu dữ liệu, dùng `cgent_extract_news` với `newsItemId` và `expectedUpdatedAt` hoặc đọc URL gốc. Đợi worker hoàn thành và đọc lại phiên bản. Worker không chạy mô hình trên tin cron.
3. Tự tổng hợp theo `cgent://contracts/editorial`. Ghi bằng `cgent_update_news_summary`, `cgent_analyze_news` hoặc `cgent_process_news_batch` với `items` tối đa 20 bài. Mỗi bài cần `newsItemId`, `expectedUpdatedAt`, `title`, `tldr`, `takeaways` và `tags`. Bản ghi qua MCP mặc định là bản chi tiết, nên có thêm `whyItMatters`, `signalLevel`, `caveats` và `codeOrCommands` khi nguồn có. Nhận cả bài share (worker chỉ viết bản ngắn cho video share). Khi một bài xung đột, cả lô được hoàn tác. Đọc lại bài trước khi thử tiếp. Chỉ đặt `replaceReady=true` khi Owner đã đồng ý thay bản đang dùng.
4. So sánh nội dung với các Lesson. Dùng `cgent_distill_news_to_lesson` với `action=match` và `matchMode=keyword` rồi đưa đề xuất. Khi được duyệt, tự soạn draft, giữ Provenance và đặt `useCbotDraft=false`.
5. Dùng `cgent_manage_news_sources` với `action=list` để xem lịch. Khi Owner yêu cầu, dùng `action=update` kèm `sourceId` và các trường cần đổi trong `fetchHour` (0–23, Việt Nam), `fetchIntervalDays` (1, 3, 7), `enabled`.

## Câu hỏi luyện tập trong Digest

1. Đọc Lesson qua `cgent_get_lesson` rồi gọi `cgent_get_lesson_practice({lessonId})` để lấy văn bản chuẩn, heading, `sourceHash`, `revision` và bộ câu hiện có.
2. Soạn tối đa một câu mỗi loại. Dùng `true_false` với hai lựa chọn cố định true/Đúng, false/Sai. Dùng `comparison` cho hai khái niệm và `scenario` cho ba phương án. Mỗi câu có `prompt`, `id`, `kind`, `options` (id, text, reason cho từng đáp án sai), `correctOptionId`, `explanation`, `evidence.quote` trích nguyên văn và tùy chọn `evidence.anchor`. Không đủ bằng chứng thì bỏ câu. Xem [mẫu](../../tests/fixtures/digest-practice.ts).
3. Đưa toàn bộ đề, đáp án, giải thích và nguồn cho Owner duyệt. Chỉ khi đã duyệt, gọi `cgent_save_lesson_practice` với `lessonId`, `schemaVersion=1`, `questions`, `sourceHash`, `expectedRevision` bằng revision đã đọc và `confirmReviewed=true`. Lệnh thay thế cả bộ. Nếu 409, đọc và duyệt lại. Digest tự chuyển về ôn nhẩm nếu nội dung thay đổi.
