# Thu thập tin theo lịch và phân tích bằng Coding Agent

**Trạng thái** IMPLEMENTED trong workspace ngày 2026-12-16, trên `c8849cb`. Chờ triển khai môi trường thật. Owner yêu cầu thay thế phần tự tóm tắt nguồn cron trong ADR-0032 và ADR-0035. Hai ADR cũ vẫn giữ nguyên nội dung.

## Phạm vi đã triển khai

1. **Scan**. Tất cả bài từ RSS và discovery, kể cả quét thủ công một nguồn, đi vào Inbox dưới dạng draft, partial, metadata_only. Đoạn mô tả nguồn có thể xuất hiện ở tldr. Cron không tạo IngestJob cho tin mới. Discovery vẫn cần worker để tìm URL. Giữ nguyên Share từng link, Gmail và hỏi đáp chủ động. Giờ quét tính theo ngày Việt Nam và khoảng 1, 3 hoặc 7 ngày. Trigger muộn quét bù một lần. Cùng nguồn có thời hạn giữ chỗ 5 phút để tránh hai lịch chạy trùng. Lượt quét riêng do Owner yêu cầu vẫn có thể chạy ngay.
2. **MCP**. Owner dùng [hướng dẫn MCP](../packages/cgent-mcp/README.md#news-qua-coding-agent). Gateway POST /api/news/agent xử lý một yêu cầu trích xuất hoặc ghi 1–20 bài trong một transaction. Xác thực quyền, phiên bản, nguồn, trạng thái, job đang chạy và lịch sử phân tích. Lỗi 409 cần đọc lại trước khi ghi. Thay thế bài ready cần replaceReady và sự đồng ý của Owner. Xử lý bài failed theo ID hiện có.
3. **Giao diện**. Reader và chọn nhiều có Chép lệnh Agent. Bài đơn có Chỉ trích xuất. Lưu vào IDE từ thanh chọn nhiều cũng lưu bài, đưa khỏi Archive. Trạng thái Chưa phân tích và Đã trích xuất dùng partial, không cộng vào số lỗi. Chỉ báo chặn IP đếm đúng lỗi liên quan.
4. **Knowledge Acquisition**. Prompt cgent-process-news yêu cầu Agent đọc nguồn, xác minh, gom nhóm sự kiện, nhận diện trùng và mâu thuẫn, đánh giá độ hữu ích, đối chiếu Lesson và ghi từng phân tích. Sau khi Owner duyệt, dùng cgent_distill_news_to_lesson với draft và statements để ghi Lesson kèm Provenance. Không tự thay đổi Lesson hoặc tự bỏ qua tin. Nhóm và đề xuất là kết quả trong phiên Agent. Với nguồn không có text hoặc caption, Agent cần công cụ đọc media hoặc ghi nhận thiếu bằng chứng.

## Phát hành

- Không cần migration hoặc biến môi trường mới cho thay đổi này trên schema đã có bản 0004. Triển khai Next.js và news-ingest-worker cùng phiên. Worker cần hỗ trợ extract. Lượt cron định kỳ chuyển tối đa 100 job xử lý cũ đang pending sang done/superseded mỗi lần, trả tin queued/processing về partial nếu không còn job. Không huỷ lease đang chạy. Khuyến nghị để job đang chạy kết thúc trước khi chuyển phiên bản.
- Chạy `yarn mcp:build` tại checkout của máy chạy Agent và kết nối lại MCP cgent. Kiểm tra prompt mới và 21 tool. Chỉ trích xuất cần worker và R2 nếu muốn đọc snapshot. Không coi rawTextSource=feed là toàn văn.
- Kiểm tra trigger GitHub Actions, cấu hình giờ từng nguồn nếu cần giãn lịch. Vercel mỗi ngày một lần là dự phòng. Hệ thống không đảm bảo đúng phút khi trigger ngoài bị trễ. Không phân bổ lại giờ hay thay đổi nguồn thật khi cài bản này.
- Kiểm chứng với nguồn thật, R2 và MCP sau deploy. Đọc danh sách failed rồi xử lý theo yêu cầu của Owner. Chưa chạy lại các bài lỗi production. Xem [kết quả kiểm tra cục bộ](../tests/manual/news-inbox.md) và [test gateway](../tests/route/news-agent.test.ts).
