---
status: accepted
---

# Mốc `crawlSince` và tuỳ chọn tự động tóm tắt đầy đủ (`autoDeepSummarize`) cho News Source TikTok

Bổ sung cho ADR-0016 và ADR-0023. Ngày 2026-12-13, Owner muốn khi chia sẻ một video TikTok vào `/share` có thể chọn chỉ lưu video đó hoặc lưu thêm hồ sơ TikTok (`@handle`) làm `News Source` (`tiktok_profile`) để hệ thống chỉ crawl các video đăng từ thời điểm lưu nguồn trở đi và tự động tóm tắt về `/news` Inbox. Thực nghiệm trên kênh `@trihuynh.dev2026` cho thấy nhiều kênh kỹ thuật có caption rất dài (900–1.500 ký tự, không cần Whisper/Vision), trong khi các kênh caption ngắn sẽ kẹt ở `partial` (`[AWAITING_ANALYSIS]`) nếu `skipHeavyMedia` luôn bị ép bật cho mọi mục `origin: "cron"`.

## Quyết định

- Giữ nguyên toàn bộ ranh giới của ADR-0016 và ADR-0023: `news-ingest-worker/` trong bước `SourceDiscoveryJob` chỉ trích xuất siêu dữ liệu thô, không truy cập database, không đọc Topic hay Lesson, và không bóc tách media nặng trong lúc dò nguồn.
- Bổ sung hai khoá tuỳ chọn trong `NewsSource.configJson` (không thêm bảng hay cột DB mới):
  - `crawlSince` (ISO-8601 UTC): mốc thời điểm bắt đầu crawl. Mặc định được gán bằng thời điểm tạo cho `News Source` loại `tiktok_profile` mới (không thay đổi hành vi của các nguồn đã tồn tại trước đó). `completeSourceDiscoveryJob` tại Next.js lọc bỏ mọi mục có ngày đăng trước `crawlSince` (kèm fallback giải mã TikTok Snowflake ID `video_id >> 32` và cơ chế fail-closed với mục không xác định được ngày đăng) trước khi cắt theo `maxItems`.
  - `autoDeepSummarize` (boolean, mặc định `false`, loại trừ lẫn nhau với `lazySummarize`): opt-in theo từng `News Source` (bật mặc định khi lưu nguồn TikTok từ `/share`). Khi `true`, `claimNextIngestJob` tại Next.js đặt `skipHeavyMedia = false` nhưng giữ `forceDeep = false` để worker ưu tiên tóm tắt từ caption khi đủ nội dung (`>= min_description_chars`) và chỉ rơi sang Whisper/Vision hoặc đọc bài ảnh `/photo/` khi caption ngắn/thiếu.
- Worker dò dư bộ đệm `+3` video cho `tiktok_profile` (tối đa `15`, nằm trong trần `20` của hợp đồng `SourceDiscoveryCompleteSchema`) để tối đa 3 video ghim cũ ở đầu hồ sơ không ăn mất hạn mức `maxItems` của video mới.

## Considered Options

- Bật `forceDeep = true` cho các mục crawl từ nguồn TikTok: sẽ bỏ qua nhánh caption đầy đủ và tải video/chạy Whisper lãng phí ngay cả với các kênh viết kịch bản chi tiết trong mô tả.
- Thêm cột mới `crawlSince` / `autoDeepSummarize` trực tiếp trên bảng `NewsSource`: đòi hỏi migration Turso và cập nhật `init-turso.sql` không cần thiết trong khi `NewsSource.configJson` đã được thiết kế sẵn cho cấu hình theo loại nguồn (ADR-0023).
- Đẩy bước lọc `crawlSince` xuống `news-ingest-worker`: phá vỡ nguyên tắc của ADR-0023 rằng mọi luật lọc nghiệp vụ và khử trùng nằm tập trung ở Next.js.

## Consequences

- Kiểm soát chi phí token theo 3 lớp: opt-in từng nguồn (`autoDeepSummarize`), ưu tiên caption trước Whisper/Vision (`forceDeep = false`), và giới hạn trần `maxItemsPerScan` mỗi lần quét.
- Thứ tự deploy giữ nguyên như ADR-0023: deploy Next.js trước `news-ingest-worker` (Next.js tương thích ngược hoàn toàn với worker cũ chưa gửi buffer `+3` video ghim).
