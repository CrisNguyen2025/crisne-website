---
status: accepted
---

# Mở rộng News Ingest Worker nhận job dò danh sách URL mới của News Source

Bổ sung cho ADR-0016. Ngày 2026-12-06, Owner muốn lưu các News Source không có RSS/Atom gốc (như trang hồ sơ người đăng trên TikTok) và bấm quét ngay hoặc hẹn giờ để hệ thống tự đưa các video mới vào `/news` ở chế độ nhẹ tiết kiệm token. Route cron trên Next.js chạy trong giới hạn thời gian ngắn của môi trường serverless nên không phù hợp để chạy `yt-dlp` dò danh sách mục mới.

## Quyết định

- Bổ sung bảng hàng đợi `SourceDiscoveryJob` cho phép `news-ingest-worker/` nhận việc dò danh sách URL mới nhất của một News Source không có RSS qua `/api/news/sources/jobs/claim` và trả kết quả qua `/api/news/sources/jobs/[id]/complete` bằng admin key.
- Worker chỉ trích xuất danh sách siêu dữ liệu thô (URL, tiêu đề tạm, thời điểm đăng, mô tả ngắn) trong giới hạn trần `maxItems` mỗi lần quét, không tự ghi database và không tự chạy bóc tách media nặng trong bước dò nguồn.
- Mọi bước khử trùng (`canonicalUrl` và `NewsDismissedTombstone`), ghi lịch sử `NewsSourceScan` và xếp hàng `IngestJob` vẫn nằm hoàn toàn ở Next.js.
- Toàn bộ ranh giới còn lại của ADR-0016 giữ nguyên: worker không truy cập thẳng database, không gọi Roadmap Assistant và không đọc Topic hay Lesson.

## Considered Options

- Chạy dò danh sách URL trực tiếp trong route `/api/news/cron` của Next.js: phụ thuộc binary `yt-dlp` trên serverless và dễ chạm giới hạn timeout khi có nhiều nguồn.
- Cho phép `IngestJob.newsItemId` nhận giá trị `NULL` để gộp chung một bảng hàng đợi: đòi hỏi dựng lại bảng `IngestJob` trên SQLite/Turso và làm phức tạp điều kiện khoá nguyên tử của luồng xử lý News Item hiện có.

## Consequences

- Thêm bảng `SourceDiscoveryJob` và các cột cấu hình nguồn (`sourceType`, `configJson`) trên `NewsSource`, đồng bộ vào `prisma/init-turso.sql` và fixture test SQL.
- Phải deploy Next.js trước `news-ingest-worker` để các endpoint claim/complete của `SourceDiscoveryJob` sẵn sàng trước khi worker mới bắt đầu hỏi hàng đợi.
