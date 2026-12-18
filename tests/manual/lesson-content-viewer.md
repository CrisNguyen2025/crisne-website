# Xem bảng và sơ đồ toàn màn hình trong Lesson

Phạm vi: bảng và sơ đồ Mermaid bị tràn cột đọc có thanh "Mở rộng", mở viewer toàn màn hình. Áp dụng cho trang đọc Lesson và Publication link, không áp dụng trong editor.

File liên quan: `components/roadmap/ContentExpander.tsx`, `components/roadmap/ContentViewer.tsx`, `lib/roadmap/pan-zoom.ts`, `components/roadmap/LessonEditorialReader.tsx`, `components/publication/PublicLessonBody.tsx`, `app/styles/globals.css` (`.content-expand-bar`, `.content-viewer*`). Test tự động: `tests/unit/pan-zoom.test.ts`, `tests/unit/content-expander.test.tsx`.

Bài mẫu: `/system-design/quy-trinh-thiet-ke-he-thong-6-buoc-uoc-luong-tai-lon-theo-quy-mo` (3 bảng, 1 flowchart).

## Case

| ID | Bước | Kỳ vọng |
|---|---|---|
| CV1 | Mở bài mẫu ở 375px | Chữ trong bảng xuống dòng, một khung cuộn; chỉ bảng và sơ đồ bị tràn có thanh "Mở rộng"; trang không cuộn ngang |
| CV2 | Mở sơ đồ ở 375px | Tự xoay ngang, màu giống trong bài; kéo, chụm hai ngón, chạm hai lần, nút `−` `+` và "Vừa khung" đúng hướng |
| CV3 | Bấm nút xoay | Đổi ngang/dọc, giữ vùng đang xem |
| CV4 | Mở bảng, cuộn cả hai chiều khi đang xoay | Dòng tiêu đề và cột đầu đứng yên, mép còn nội dung mờ đi, cuộn không bị chặn |
| CV5 | Đóng bằng nút X và `Esc` | Về đúng vị trí trang, focus về nút "Mở rộng" |
| CV6 | Mở ở 1280px | Không xoay, không có nút xoay; `Ctrl` + lăn chuột zoom tại con trỏ |
| CV7 | Dark mode | Ô ghim có nền đặc, chữ không chồng nhau |
| CV8 | iPhone thật (Safari và PWA): CV2 đến CV5 | Cuộn và chụm mượt, không zoom cả trang, không bị tai thỏ che |
| CV9 | Android thật (Chrome và PWA): CV2 đến CV5 | Như CV8 |
| CV10 | Mở Publication link `/p/<token>` của bài có bảng rộng | Như CV1, CV2 |

## Ghi kết quả

### Lần chạy 1: 2026-12-18 (chưa commit, trên `13a9264`)

Môi trường: `corepack yarn dev` (3334), Turso thật, Owner bypass, trình duyệt pane của Claude Code giả lập 375x812 và 1280x800. Cử chỉ chạm là `PointerEvent`/`TouchEvent` giả lập, không phải ngón tay thật.

| ID | Kết quả | Ghi chú |
|---|---|---|
| CV1 | Pass | 2/3 bảng vừa cột (341px); bảng 4 cột (433px) và sơ đồ có thanh; `scrollWidth` trang 375 |
| CV2 | Pass sau khi sửa | Lỗi 1. Kéo lên 60px trên màn hình dịch đúng 60px theo trục x của sơ đồ; chụm dừng ở 300%; chạm hai lần 100% ↔ 47% |
| CV3 | Pass | Giữ tỉ lệ 78% khi đổi sang dọc |
| CV4 | Pass | Bảng nhân dài trong DOM (24 dòng, 9 cột): `touchmove` cả hai hướng không bị `preventDefault`. Chưa cuộn bằng ngón tay thật |
| CV5 | Pass | Nút X: focus về "Mở rộng sơ đồ", `scrollY` giữ nguyên; `Esc` đóng được |
| CV6 | Pass một phần | Mở ở 100%, không xoay. Zoom bằng `WheelEvent` có `ctrlKey` mới thử ở 375px |
| CV7 | Pass | Đổi class `dark` bằng tay |
| CV8 | Chưa chạy | Cần máy thật |
| CV9 | Chưa chạy | Cần máy thật |
| CV10 | Chưa chạy | Component dùng chung, `PublicLessonBody` có unit test |

**Lỗi tìm thấy**

1. CV2: sơ đồ trong viewer thành khối đen vì bản sao bị xoá thuộc tính `style`, nơi Mermaid 13 giữ biến màu. Đã sửa: chỉ bỏ `max-width` và `min-width`.
