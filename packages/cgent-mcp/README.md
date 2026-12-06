# CGent MCP Server (`packages/cgent-mcp`)

Thin `stdio` Model Context Protocol server cho phép các Coding Agent trên IDE (Claude Code, Antigravity, Cursor, Codex) của `Owner` đọc chuẩn cá nhân (`Owner Memory`, `Topic`, `Lesson`), kéo hàng đợi hành động (`/digest`, `/radar`, `contradicts`) và đúc kết tri thức ngược về CGent qua Next.js Gateway (`ADR-0027`).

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
- Khi đúc kết bài học mới từ IDE về CGent: ưu tiên `cgent_save_lesson` ở chế độ mặc định `writeMode="append"` để bảo toàn `Provenance`, chỉ dùng `replace` khi Owner xác nhận rõ.
```

## 4. Danh sách 9 Công cụ

- **Read (`readOnlyHint: true`):**
  1. `cgent_get_owner_memories`: đọc `Owner Memory` đang hoạt động (`techstack`, `preference`, `goal`, `background`, `note`).
  2. `cgent_list_topics`: liệt kê danh mục `Topic` hoặc dàn ý `Section` + `Lesson` kèm `Lesson Status`.
  3. `cgent_search_knowledge`: tìm kiếm lai BM25 + Gemini 3072d qua `Cbot` (`/mcp/retrieve`), tự fallback sang từ khoá (`/api/v1/search`) khi Python đang ngủ.
  4. `cgent_get_lesson`: đọc toàn văn `Lesson` dạng Markdown sạch kèm `Provenance` và quan hệ `prerequisite` / `contradicts`.
  5. `cgent_get_action_queue`: kéo bài đến hạn ôn `/digest`, bài `target`/`learning`, cảnh báo `contradicts` và khoảng trống `/radar`.
- **Change (`readOnlyHint: false`):** 6. `cgent_save_lesson`: tạo mới hoặc cập nhật `Lesson` (mặc định `writeMode = "append"` để bảo toàn `<span data-provenance-ref>`, bắt buộc `confirmOverwrite = true` khi chọn `replace`). 7. `cgent_update_lesson_status`: đổi nhanh `Lesson Status` (`target` | `learning` | `known`) không kích hoạt RAG re-index. 8. `cgent_save_owner_memory`: lưu quy ước hoặc quyết định kỹ thuật mới vào `Owner Memory` (`source = "explicit"`). 9. `cgent_capture_news_url`: đẩy URL tài liệu / release note vào hộp `/news` để worker xử lý nền.
