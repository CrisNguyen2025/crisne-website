---
status: accepted
---

# Đồ thị `prerequisite` Có hướng (DAG) và Hàng đợi Staging Mobile-to-IDE (`ideStage`)

Mở rộng `ADR-0026` và `ADR-0031`. Sau khi đưa `KnowledgeRelation` (`prerequisite`, `contradicts`, `relates`) và quy trình **Agent CQRS** (`ADR-0031`) vào sử dụng, hệ thống phát sinh hai giới hạn: (1) hàm `canonicalLessonPair` sắp xếp từ điển UUIDv7 cho mọi `relationType` nên làm mất chiều có hướng của quan hệ `prerequisite` khi bài nền tảng được tạo sau bài nâng cao, và (2) nút chép lệnh clipboard tại `/news` bị đứt mạch khi `Owner` sơ tuyển tin trên thiết bị di động PWA trước rồi mới mở Coding Agent IDE trên máy tính.

## Quyết định

- **Bảo toàn chiều có hướng (DAG) cho `KnowledgeRelation` (`relationType = "prerequisite"`):**
  - Giữ nguyên `canonicalLessonPair(a, b)` cho các cạnh vô hướng (`relates`, `contradicts`).
  - Riêng `prerequisite` lưu đúng chiều có hướng: `fromLessonId` là bài nền tảng cần học trước, `toLessonId` là bài phụ thuộc được mở khoá sau. Không đổi DDL Prisma (`@@unique([fromLessonId, toLessonId, relationType])` giữ nguyên).
  - Bắt buộc kiểm tra chống chu trình DAG (`wouldCreatePrerequisiteCycle`) trước khi ghi mới cạnh `prerequisite` qua `/api/v1/roadmaps/items/[id]/relations` (trả `409 PREREQUISITE_CYCLE` nếu tạo vòng lặp) và khi tích hợp trong `linkRelatedLessons`.
  - Mở rộng `RelatedLessonDto` (chỉ trả cho `Owner`) thêm `direction?: "requires" | "unlocks"` và `lessonStatus?: LessonStatus` riêng cho `prerequisite` để `RelatedLessons` tách rõ nhóm **Cần học trước** và **Mở khoá bài sau**.

- **Hàng đợi Staging Mobile-to-IDE (`ideStage`, `0` migration DB):**
  - Lưu metadata gọn `ideStage` (`stagedAt`, `targetTopicSlug`, `targetLessonId`, `writeModeHint`, `note`) bên trong cột JSON `NewsItem.summaryMeta` sẵn có (không thêm bảng hay cột DB mới).
  - Hỗ trợ `view = "staged"` trên `/api/news` và `cgent_list_news`, cùng thao tác hàng loạt `stage_ide` / `unstage_ide` trên `/api/news/bulk` và nút 1 chạm trên `ProcessNewsSheet`.
  - Tự động xoá cờ `ideStage` khi `NewsItem` được chưng cất (`POST /api/news/process-batch`), nén lưu trữ (`POST /api/news/archive`), bỏ lưu (`isSaved = false`) hoặc bỏ qua (`reviewStatus = "dismissed"`).
  - Cách ly tuyệt đối `ideStage` khỏi `Publication` `/p/<token>` (`lib/publication/news-item-adapter.ts`) và giữ `0` LLM write token phía server theo `ADR-0031`.

## Considered Options

- **Thêm cột `stagedAt` riêng trên bảng `NewsItem`:** cho phép đánh index trực tiếp nhưng đòi hỏi migration Turso và cập nhật `init-turso.sql` cho tính năng gọn thuộc metadata hàng đợi; dùng `NewsItem.summaryMeta.ideStage` giữ `0` migration giống quy ước `NewsSource.configJson` ở `ADR-0032`.
- **Thêm cột hoặc bảng cạnh có hướng mới cho `prerequisite`:** dư thừa vì `KnowledgeRelation` đã có `fromLessonId` và `toLessonId` có thể biểu diễn chiều từ bài tiên quyết sang bài phụ thuộc.

## Consequences

- `Owner` trên Mobile PWA chỉ cần 1 chạm đẩy các `NewsItem` đã tóm tắt xong vào hàng đợi IDE; trên máy tính, Coding Agent đọc `cgent-distill-saved` (MCP Prompt) kèm nguyên bản từ R2 (`includeRawText`) để biên soạn chuẩn `cgent://contracts/editorial`.
- Cần chạy rà soát dữ liệu `KnowledgeRelation` có `relationType = "prerequisite"` hiện hữu trên Turso nếu có cạnh từng bị đảo chiều bởi `canonicalLessonPair` trước ngày `2026-12-13`.
