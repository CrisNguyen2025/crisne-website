---
status: superseded by ADR-0028
---

# Cầu nối MCP cục bộ (`stdio`) cho phép Coding Agent của Owner tra cứu và cập nhật CGent qua Gateway

Mở rộng ADR-0002, ADR-0010, ADR-0017, ADR-0020, ADR-0025 và ADR-0026. Hiện tại kho tri thức CGent và trợ lý Cbot chỉ tương tác qua trình duyệt web (bao gồm WebMCP trên `document.modelContext`), trong khi phần lớn thời gian làm việc thực tế của `Owner` diễn ra bên trong các môi trường Coding Agent trên máy tính (Claude Code, Antigravity, Cursor, Codex) ở nhiều dự án khác nhau. Dự án bổ sung package `packages/cgent-mcp` chạy giao thức MCP qua `stdio` để nối trực tiếp các Coding Agent của `Owner` với CGent.

## Quyết định

- **Kiến trúc Thin `stdio` MCP qua Next.js Gateway, không bọc khung chat LLM của Cbot:**
  - `packages/cgent-mcp` chạy cục bộ trên máy `Owner`, gửi header máy-gọi-máy `x-admin-key` tới Next.js Gateway (`CGENT_BASE_URL`) để định danh `Actor = Owner` theo đúng ADR-0002; tuyệt đối không gọi trực tiếp cổng nội bộ của tiến trình Python hay kết nối thẳng tới Turso.
  - Coding Agent trên IDE nhận dữ liệu JSON/Markdown có cấu trúc từ `/api/v1/*` và hai endpoint đọc JSON không sinh văn bản LLM trên Cbot đi qua proxy (`/api/roadmap-assistant/mcp/retrieve` cho Hybrid Search 3072d + BM25 và `/api/roadmap-assistant/mcp/action-queue` hợp nhất tín hiệu `/digest`, `/radar`, `contradicts`). Nếu tiến trình Python đang ngủ hoặc lỗi mạng, tìm kiếm tự động rơi về `/api/v1/search` theo từ khoá.
- **Tách bạch nhóm công cụ Đọc và Thay đổi kèm bảo vệ Human-in-the-loop & Provenance:**
  - Bộ công cụ giới hạn gọn ở 9 tools: 5 Read tools (`readOnlyHint = true` để IDE tự động chạy khi cần đối chiếu `Owner Memory`, `Topic`, `Lesson` hoặc hàng đợi hành động) và 4 Change tools (`readOnlyHint = false` để IDE hiển thị hộp thoại xác nhận quyền của `Owner` thay cho thẻ `Preview` trên giao diện web).
  - Khi cập nhật `Lesson` đã tồn tại qua `cgent_save_lesson`, chế độ mặc định là `append` (nối nội dung mới vào cuối bài) nhằm bảo toàn nguyên vẹn các marker `<span data-provenance-ref>` hiện có (ADR-0017); chế độ ghi đè toàn bài (`replace`) bắt buộc cờ tường minh `confirmOverwrite = true`.
  - Không mở công cụ xoá `Topic`, xoá `Lesson` hay quản lý link `Publication` (`/p/<token>`) trên MCP; không truyền bất kỳ OAuth token nào của `OwnerConnector` về phía MCP.
- **Cấu hình ở mức máy cá nhân của Owner:** Cấu hình chạy `cgent-mcp` và khoá xác thực đặt ở Global MCP của IDE trên máy riêng của `Owner`, không đưa vào `.agents/adapter/mcp.json` dùng chung của repository công khai.

## Considered Options

- **Bọc trực tiếp `/api/roadmap-assistant/chat` thành một tool hỏi đáp tự nhiên duy nhất:** gây nhân đôi độ trễ và chi phí suy luận giữa hai tầng LLM, mất cấu trúc dữ liệu gốc của `Lesson` và vướng trạng thái `Pending Action` giữ trong RAM theo `thread_id` (ADR-0012).
- **Cho MCP Server đọc/ghi thẳng SQLite hoặc Turso bằng credential cơ sở dữ liệu:** bỏ qua toàn bộ lớp kiểm tra trùng lặp, chuẩn hoá HTML, lọc bảo mật `Owner Memory` và làm rớt cơ chế báo `notifyRoadmapChanged()` / `notifyOwnerMemoryChanged()` cho Cbot.

## Consequences

- Bổ sung hai đường dẫn chỉ dành cho `Owner` (`mcp/retrieve`, `mcp/action-queue`) vào proxy `/api/roadmap-assistant/[...path]` và router FastAPI của `roadmap-rag-assistant`, cùng phương thức `GET /api/v1/roadmaps/items/[id]` hỗ trợ tra cứu trực tiếp một `Lesson` theo `id` hoặc `slug`.
- Khi triển khai lên môi trường thực tế, cần cập nhật `roadmap-rag-assistant` trước Next.js để hai endpoint `/mcp/*` sẵn sàng trước khi mở proxy.
