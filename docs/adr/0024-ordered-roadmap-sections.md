---
status: accepted
---

# Nâng cấp Section thành thực thể riêng có thứ tự và mô tả cho Topic

Thay ADR-0009. Ở giai đoạn khởi tạo kho tri thức, trường `RoadmapItem.section` dạng chuỗi tự do giúp nhập nhanh Lesson mà không cần tạo khung trước. Khi các Topic lớn dần thành giáo trình học lâu dài, chuỗi tự do bộc lộ bốn giới hạn: thứ tự các Section bị trói vào Lesson đầu tiên, không lưu được mô tả ngắn cho từng chương, không giữ được chương rỗng đang lên dàn ý, và đổi tên phải cập nhật hàng loạt Lesson. Như ADR-0009 đã dự liệu, dự án tách `RoadmapSection` thành bảng riêng có thứ tự rõ ràng.

## Quyết định

- Giữ thuật ngữ **Section** trong code và Glossary (ADR-0007), bổ sung từ đồng nghĩa hợp lệ `chương` trong `_Also_` và hiển thị trên giao diện là **Chương** (đánh số thứ tự hiển thị tự động theo `order`, không lưu số cứng vào tên).
- Bổ sung bảng `RoadmapSection` thuộc một `Roadmap` (`Topic`), gồm `title` (duy nhất trong Topic theo chuẩn hoá không phân biệt hoa thường), `description` một dòng tuỳ chọn và `order`.
- `RoadmapItem` liên kết tuỳ chọn tới `RoadmapSection` qua `sectionId` (`onDelete: SetNull`):
  - Tạo nhanh Lesson không bắt buộc chọn Section; bài chưa xếp nằm ở khay **Chưa xếp chương** cuối Topic.
  - Xoá một Section chỉ đưa các Lesson bên trong về trạng thái chưa xếp chương, không xoá Lesson.
  - Thứ tự hiển thị của Topic đi theo `RoadmapSection.order`, bên trong mỗi Section đi theo `RoadmapItem.order`.
- Chỉ `Owner` tạo, sửa, sắp xếp hoặc xoá Section (ADR-0002, ADR-0022), và mọi thay đổi cấu trúc kích hoạt `notifyRoadmapChanged()`. Section rỗng chỉ hiển thị cho `Owner`.
- Trong giai đoạn chuyển tiếp, trường chuỗi `RoadmapItem.section` vẫn được đồng bộ song song (`dual-write`) để đảm bảo tương thích ngược cho export, test và rollback an toàn.

## Considered Options

- **Giữ nguyên chuỗi `RoadmapItem.section` và lưu thứ tự dạng mảng JSON trên `Roadmap`:** không có khoá ngoại, dễ lệch tên khi sửa Lesson và không lưu gọn mô tả riêng từng chương.
- **Đổi tên toàn bộ khái niệm thành `Chapter` trong code:** vi phạm ADR-0007 (code mới đặt theo tên đang có trong codebase) và gây đứt gãy không cần thiết trên API/SDK.
- **Bắt buộc mọi Lesson phải có `sectionId` (`NOT NULL`):** cản trở thao tác lưu nhanh từ News Factory hoặc lệnh tạo bài ngắn qua Cbot.

## Consequences

- Cập nhật `prisma/schema.prisma`, migration Turso có sổ cái theo dõi, `prisma/init-turso.sql` và fixture test SQL; cung cấp script quy đổi dữ liệu hiện có từ `RoadmapItem.section` sang `RoadmapSection` kèm bản sao lưu.
- Cập nhật `full-export`, điều hướng Bài trước/Bài sau của trang đọc Lesson và các lệnh liệt kê/đổi tên mục/`/next` của Cbot để đọc đúng thứ tự Section.
- ADR-0009 được đánh dấu `superseded by ADR-0024`; nội dung ADR-0009 giữ nguyên.
