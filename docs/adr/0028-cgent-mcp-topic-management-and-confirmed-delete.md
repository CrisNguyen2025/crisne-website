---
status: superseded by ADR-0029
---

# Mở rộng CGent MCP Server hỗ trợ quản trị Topic và xoá có cờ xác nhận (`confirmDelete`)

Thay ADR-0027. Ngày 2026-12-07, trong quá trình vận hành thực tế `packages/cgent-mcp` từ IDE (Antigravity, Claude Code), `Owner` quyết định cho phép quản trị trọn vòng đời `Topic` (tạo mới, đổi tên, cập nhật, xoá) và dọn dẹp các `Lesson` nháp/lỗi thời ngay trên IDE thay vì phải quay lại giao diện trình duyệt.

Mọi quyết định cốt lõi khác của ADR-0027 vẫn giữ nguyên: kiến trúc Thin `stdio` MCP chỉ gọi qua Next.js Gateway bằng `x-admin-key` (`Actor = Owner`), không gọi thẳng tiến trình Python hay Turso, hai endpoint đọc JSON không-LLM (`/mcp/retrieve`, `/mcp/action-queue`) kèm fallback từ khoá, mặc định `writeMode = "append"` để bảo toàn `<span data-provenance-ref>` (ADR-0017), không mở quản lý link `Publication` (`/p/<token>`), không truyền OAuth token của `OwnerConnector`, và chỉ khai báo khoá ở Global MCP cá nhân.

## Quyết định

- **Mở rộng bộ công cụ lên 12 tools (5 Read + 7 Change):**
  - Bổ sung `cgent_save_topic` (`POST /api/v1/roadmaps` khi tạo mới, `PATCH /api/v1/roadmaps/[slug]` khi đổi `title`, `description` hoặc `isLocked`).
  - Bổ sung `cgent_delete_topic` (`DELETE /api/v1/roadmaps/[slug]`) và `cgent_delete_lesson` (`DELETE /api/v1/roadmaps/items/[id]`, hỗ trợ xoá đơn `lessonId` hoặc theo lô `lessonIds`).
- **Chốt chặn hai lớp cho thao tác xoá không thể hoàn tác:**
  - Cả `cgent_delete_topic` và `cgent_delete_lesson` đều gắn `annotations: { readOnlyHint: false, destructiveHint: true }` để IDE hiển thị hộp thoại xác nhận quyền của `Owner`.
  - Ở tầng code của `packages/cgent-mcp`, cả hai tool bắt buộc tham số tường minh `confirmDelete = true` (mặc định `false`); nếu gọi thiếu cờ này, MCP server từ chối ngay tại máy cục bộ mà không phát bất kỳ request `DELETE` nào lên Gateway.

## Considered Options

- **Giữ nguyên cấm xoá theo ADR-0027, buộc mở trình duyệt web hoặc gọi HTTP thủ công mỗi lần dọn bài nháp/đổi tên Topic:** gây đứt mạch làm việc trên IDE và dễ dẫn tới các script gọi API lẻ bên ngoài không đi qua kiểm tra an toàn tập trung của MCP.
- **Mở tool xoá không có cờ `confirmDelete` tường minh:** rủi ro cao nếu IDE được người dùng bật chế độ auto-approve tool calls; cờ `confirmDelete = true` buộc Agent phải nhận thức rõ tính phá huỷ trước khi thực thi.

## Consequences

- `packages/cgent-mcp` tăng từ 9 lên 12 tools, tái sử dụng hoàn toàn các route `/api/v1/roadmaps` và `/api/v1/roadmaps/items/[id]` sẵn có trên Next.js Gateway (đã tự kích hoạt `notifyRoadmapChanged()` và dọn `SlugRedirect` / `OwnerMemory` theo `scopeTopicSlug`).
- Khi `GET /api/v1/roadmaps/items/[id]` chưa được triển khai trên môi trường đích (trả `405`), `cgent_delete_lesson` tự phân giải `slug -> id` qua dàn ý `GET /api/v1/roadmaps/[slug]?mode=outline`.
