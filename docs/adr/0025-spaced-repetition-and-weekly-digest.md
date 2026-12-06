---
status: accepted
---

# Lịch ôn tập ngắt quãng thích ứng (FSRS-lite) và bản tóm tắt học tập tuần (`/digest`)

Mở rộng ADR-0010 và ADR-0020. Việc sắp xếp bài `known` cần ôn thuần theo `statusUpdatedAt` cũ nhất không phân biệt được bài Owner đã nắm rất chắc qua nhiều lần kiểm tra với bài vừa học xong còn dễ quên, đồng thời các tín hiệu học tập bị phân tán giữa trang Topic, hộp tin `/news` và lịch sử Quiz. Dự án bổ sung lịch ôn tập thích ứng gọn nhẹ ngay trên `RoadmapItem` và lệnh tổng hợp `/digest` cho `Owner`.

## Quyết định

- **Giữ nguyên 3 giá trị `Lesson Status` (`target`, `learning`, `known`) của ADR-0010.** Bổ sung các trường lịch ôn tập riêng của `Owner` trên `RoadmapItem` (`reviewIntervalDays`, `nextReviewAt`, `easeScore`) để phản ánh độ bền trí nhớ mà không tạo thêm trạng thái bài học mới.
- **Cập nhật lịch qua kết quả Active Recall Quiz (`Preview -> ok`):** Khi `Owner` hoàn thành `/quiz` của một Lesson, hệ thống tính khoảng giãn cách ôn tập kế tiếp dựa trên tỉ lệ câu trả lời đúng và độ khó hiện tại, hiển thị trong thẻ `Preview` xác nhận cùng thao tác cập nhật tiến độ. Việc chỉ cập nhật các trường lịch ôn tập không kích hoạt re-index RAG (giống `status` ở ADR-0010).
- **Cách ly tuyệt đối dữ liệu tiến độ:** Các trường `reviewIntervalDays`, `nextReviewAt`, `easeScore` không bao giờ xuất hiện trong `full-export`, trang Publication `/p/<token>` (ADR-0022) hay câu trả lời cho `Visitor`.
- **Bản tóm tắt học tập tuần (`/digest`):** Bổ sung lệnh Slash `/digest` (Owner-only, xử lý trước bộ định tuyến theo ADR-0021) và thẻ tổng hợp gọn gom 4 nhóm tín hiệu thực tế:
  1. Các Lesson `known` đã đến hạn ôn (`nextReviewAt <= now`) hoặc lâu nhất chưa có lịch;
  2. Các Lesson `learning` đang mở quá 14 ngày chưa hoàn tất;
  3. Các Lesson có cảnh báo tri thức mới mâu thuẫn hoặc ra phiên bản mới (`contradicts`);
  4. Số lượng `News Item` đã lưu ở `/news` đang chờ đưa vào Lesson.

## Considered Options

- **Tạo bảng lịch sử từng thẻ flashcard riêng (kiểu Anki đầy đủ):** vi phạm nguyên tắc chống YAGNI khi đơn vị học tập của hệ thống là từng Lesson kèm Quiz 3–5 câu trực tiếp trên nội dung bài.
- **Gửi email/thông báo đẩy tự động mỗi tuần qua cron:** tăng phụ thuộc dịch vụ gửi thư ngoài và dễ gây nhiễu; hiển thị trực tiếp qua `/digest` và trang chủ khi Owner mở workspace là đủ gọn và kiểm soát được.

## Consequences

- Mở rộng `prisma/schema.prisma`, migration SQL cho Turso và fixture test cho 3 cột lịch ôn tập trên `RoadmapItem`.
- Nâng cấp `filter_and_sort_review_lessons`, `QuizCommands` và `SlashCommandMixin` trong `roadmap-rag-assistant` để ưu tiên bài đến hạn `nextReviewAt` trước khi rơi về `statusUpdatedAt`.
