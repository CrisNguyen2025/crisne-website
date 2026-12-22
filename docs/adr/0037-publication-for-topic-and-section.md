---
status: accepted
---

# Publication cho Topic và Section

Bổ sung cho [`ADR-0022`](0022-owner-only-site-except-publication-link.md). Ngày 2026-12-22, `Owner` muốn gửi cả một Topic hoặc một Section trong một link, thay vì publish từng Lesson. ADR-0022 chốt "không có trang danh sách cho Visitor" và token chỉ mở đúng một mục, nên hai điểm đó được nới đúng trong phạm vi dưới đây. Phần còn lại của ADR-0022 giữ nguyên.

## Quyết định

- **Bốn loại nội dung.** `Publication` thêm `roadmapId` (Topic) và `sectionId` (Section), cùng kiểu cột FK nullable, unique, `onDelete: Cascade`.
- **Nội dung live, gồm cả thành viên.** Link Topic hoặc Section mở mọi Lesson **đang** thuộc phạm vi đó, kể cả Lesson thêm sau khi publish. Lesson chưa có nội dung bị ẩn.
- **Token mở đúng một phạm vi.** `/p/<token>` là mục lục, `/p/<token>/l/<lessonSlug>` là một Lesson. Lesson luôn được tra trong phạm vi của token, không tra theo slug đơn lẻ; ngoài phạm vi trả cùng 404 như token sai.
- **Trang mục lục là ngoại lệ duy nhất cho "không có trang danh sách".** Nó chỉ liệt kê Lesson trong phạm vi của token, không liệt kê Topic khác.
- **Section theo tên đang hiển thị.** Lesson thuộc Section khi cùng Topic và tên Section trùng (không phân biệt hoa thường và khoảng trắng). Đổi tên Section giữ link; bỏ Section, gộp Section hoặc xoá Topic làm link chết.
- **Nguồn tham khảo được hiện.** Trang Lesson public liệt kê tên nguồn, tiêu đề và URL lấy từ Provenance. Đoạn trích, thời điểm thu thập và marker theo câu vẫn chỉ `Owner` thấy. Điểm này ghi đúng behavior đang chạy và thay chữ "Provenance" trong danh sách dữ liệu riêng của ADR-0022.
- **Không đổi:** MCP không publish hoặc thu hồi; không có `expiresAt`; Lesson Status và trạng thái review không bao giờ tới trang.

## Considered Options

- **Chốt danh sách Lesson lúc publish:** bài mới không tự lộ, nhưng phải thêm bảng membership và publish lại mỗi lần thêm bài. `Owner` chọn live.
- **Publish từng Lesson rồi ghép mục lục:** không thêm cột, nhưng `Owner` phải bấm cho từng bài và có nhiều token phải thu hồi.
- **Ẩn nguồn tham khảo trên trang public:** đúng chữ ADR-0022 nhưng đổi nội dung của các link Lesson đã gửi và mất dẫn nguồn.

## Consequences

- Phải thêm hai cột trên Turso (`yarn db:migrate --remote`) **trước** khi deploy code, nếu không mọi truy vấn `Publication` lỗi, gồm cả link đang dùng. Không có `--remote` thì lệnh chỉ chạy trên `prisma/dev.db`.
- Một link Topic mở nhiều bài: viết nháp hay ghi chú riêng vào Lesson trong phạm vi đã publish là công khai ngay. UI Lesson phải báo khi bài đang nằm trong link như vậy.
- Đổi slug Lesson làm link con cũ chết; link mục lục vẫn sống.
