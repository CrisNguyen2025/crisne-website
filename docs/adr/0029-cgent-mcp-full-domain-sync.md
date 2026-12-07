---
status: superseded by ADR-0030
---

# Đồng bộ toàn diện 4 trụ cột Domain CGent trên MCP Server (`Section`, `KnowledgeRelation`, vòng đời `Owner Memory`, `/news` & `Provenance`)

Thay ADR-0028. Ngày 2026-12-07, sau khi đưa `packages/cgent-mcp` vào vận hành hằng ngày trên IDE (Antigravity, Claude Code), `Owner` quyết định hoàn tất đồng bộ 100% các trụ cột quản trị tri thức còn lại của CGent lên giao thức MCP để IDE Coding Agent có thể thực hiện trọn vẹn luồng học tập, chuẩn hoá cấu trúc `Section`, đối soát đồ thị `KnowledgeRelation`, duyệt `Owner Memory` gợi ý kiểu Rovo và chưng cất `NewsItem` từ `/news` thành `Lesson` có gắn `Provenance` cấp câu mà không phải chuyển qua lại trình duyệt.

Toàn bộ ranh giới an toàn cốt lõi của ADR-0027 và ADR-0028 được giữ nguyên: kiến trúc Thin `stdio` MCP chỉ gọi qua Next.js Gateway bằng `x-admin-key` (`Actor = Owner`), không gọi thẳng tiến trình Python hay Turso, hai endpoint đọc JSON không-LLM (`/mcp/retrieve`, `/mcp/action-queue`) kèm fallback từ khoá, mặc định `writeMode = "append"` trên `cgent_save_lesson`, bắt buộc `confirmDelete = true` cho mọi thao tác xoá vĩnh viễn, không mở quản lý `Publication` (`/p/<token>`), không lộ OAuth token của `OwnerConnector`, và chỉ khai báo khoá ở Global MCP cá nhân.

## Quyết định

- **Mở rộng bộ công cụ `packages/cgent-mcp` lên 16 tools (6 Read + 10 Change):**
  1. **Quản trị `Section` có thứ tự & Sắp xếp `Lesson` (ADR-0024):** bổ sung `cgent_manage_sections` nối vào `/api/v1/roadmaps/[slug]/sections` (`POST` tạo mới, `PATCH` đổi tên đồng bộ `RoadmapSection` + `RoadmapItem.section`, `DELETE` giải tán `Section` về `null` mà không xoá `Lesson`, `PUT` đổi thứ tự `Section`) và `POST /api/v1/roadmaps/items/reorder` (đổi thứ tự `Lesson` trong `Topic`, tự giữ nguyên thứ tự tương đối của các `Lesson` còn lại).
  2. **Đồ thị `KnowledgeRelation` & Giải quyết `contradicts` (ADR-0017, ADR-0026):** bổ sung `cgent_manage_lesson_relation` nối vào `/api/v1/roadmaps/items/[id]/relations` (`POST` tạo/cập nhật liên kết `prerequisite | contradicts | relates`, `PATCH` chốt trạng thái `accepted | dismissed | pending_review`, `DELETE` gỡ liên kết).
  3. **Trọn vòng đời Rovo `Owner Memory` (ADR-0020):** mở rộng `cgent_get_owner_memories` lọc theo `status` (`active | pending | archived | all`) và `origin` (`all | explicit | auto`); nâng cấp `cgent_save_owner_memory` hỗ trợ duyệt `pending -> active` (Gateway tự động chuyển bản ghi `replacesMemoryId` sang `archived` trong cùng transaction), chỉnh sửa nội dung/phạm vi, lưu trữ (`status = "archived"`), khôi phục (`restoreReplacedId`) và xoá cứng (`action = "delete"` bắt buộc `confirmDelete = true`).
  4. **Duyệt hộp `/news`, Triage & Chưng cất `Lesson` kèm `Provenance` cấp câu (ADR-0016, ADR-0017):**
     - Bổ sung `cgent_list_news` (`readOnlyHint: true`) đọc danh sách rút gọn từ `GET /api/news` (lọc `view`, `ingestStatus`, `tag`, `q`) hoặc chi tiết `tldr`/`takeaways` từ `GET /api/news/[id]`, chủ động lược bỏ trường `publicationToken` khỏi phản hồi MCP để tuân thủ chặt ranh giới `Publication` (ADR-0022).
     - Bổ sung `cgent_distill_news_to_lesson` hỗ trợ phân loại nhanh hộp `/news` (`POST /api/news/bulk`: `save | dismiss | mark_read | reingest`) và chưng cất lô `NewsItem` sẵn sàng (`ingestStatus = "ready"`) vào `Lesson` mới hoặc nối vào `Lesson` hiện có qua `POST /api/news/process-batch` — bảo đảm sinh đầy đủ marker `<span data-provenance-ref="<uuid>">`, bản ghi `KnowledgeProvenance`, bản sao R2 snapshot bất biến, liên kết `KnowledgeRelation` và lưu trữ `savedArchived` kèm `compactSummary`.

## Considered Options

- **Dùng `cgent_save_lesson` thông thường để chép tay tóm tắt từ `/news` vào `Lesson`:** làm đứt chuỗi `Provenance` cấp câu (`KnowledgeProvenance` + R2 snapshot) vốn là bất biến cốt lõi của ADR-0017 và khiến `NewsItem` không được chuyển trạng thái `savedArchived` có liên kết ngược `linkedLessons`. Việc đi qua đúng `POST /api/news/process-batch` giữ đồng nhất 100% bất biến dữ liệu giữa Web UI và IDE.
- **Tách riêng mỗi thao tác con (`create_section`, `rename_section`, `approve_memory`, `archive_memory`, `triage_news`, ...) thành từng tool rời (> 24 tools):** làm phình danh sách tool schema nạp vào ngữ cảnh của IDE Agent ở mỗi lượt hội thoại; gom theo thực thể domain (`cgent_manage_sections`, `cgent_manage_lesson_relation`, `cgent_save_owner_memory`, `cgent_distill_news_to_lesson`) giữ tổng số tool gọn ở mức 16.

## Consequences

- Coding Agent trên IDE đạt độ đồng bộ domain toàn diện với CGent (từ `/news` -> `Provenance` -> `Lesson` / `Section` / `KnowledgeRelation` -> FSRS `/digest` & `/radar` -> Rovo `Owner Memory`) trên cùng một lớp kiểm quyền và xác thực Zod của Next.js Gateway.
- Tách module đăng ký công cụ MCP thành `read-tools.ts`, `change-tools.ts` và `memory-news-tools.ts` để giữ độ phức tạp nhận thức thấp và dễ kiểm thử đơn vị.
