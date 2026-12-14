---
status: accepted
---

# Capture `/news` do Coding Agent tự tóm tắt và job `extract` không gọi LLM

Bổ sung cho [`ADR-0031`](0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md) và [`ADR-0016`](0016-news-ingest-worker-separate-service.md). ADR-0031 đưa chi phí biên soạn về Coding Agent nhưng chỉ cắt LLM của `Cbot`. Khi `Owner` lưu link qua `cgent_capture_news_url`, `news-ingest-worker` vẫn gọi Gemini/Groq để tóm tắt, dù Coding Agent đang mở phiên đã có thể tự đọc trang và tóm tắt. Từ 2026-12-14, luồng capture từ Coding Agent cũng theo nguyên tắc `0` LLM token phía server.

```mermaid
flowchart LR
    Agent["Coding Agent"] -->|"cgent_capture_news_url(url, tldr, takeaways)"| Ingest["/api/ingest"]
    Ingest -->|"NewsItem ready + IngestJob kind=extract"| DB[("Turso")]
    Worker["news-ingest-worker"] -->|"claim supportedKinds gồm extract"| Ingest2["/api/news/jobs/claim"]
    Worker -->|"complete outcome=extracted, rawText"| Complete["/api/news/jobs/{id}/complete"]
    Complete -->|"giữ tldr/takeaways, lưu snapshot R2"| DB
```

## Quyết định

- `IngestRequest` nhận thêm `tldr` và `takeaways` do Coding Agent soạn theo `cgent://contracts/editorial`. Hai trường đi cùng nhau, cùng giới hạn độ dài với tóm tắt của worker. Khi có, `NewsItem` được tạo ở trạng thái `ready` với tóm tắt đó, kèm một `IngestJob` loại mới `extract`.
- Job `extract` chỉ trích xuất nội dung để tạo snapshot R2 (Provenance, chống link chết theo ADR-0017). Worker không gọi LLM tóm tắt, và Next.js luôn trả `skipHeavyMedia = true` cho loại job này nên worker cũng không chạy Whisper/Vision.
- Worker báo kết quả bằng outcome mới `extracted`: Next.js cập nhật metadata (`author`, `thumbnailUrl`, `publishedAt`, `extractionMethod`, `extractedAt`, `extractedTextR2Key`) và giữ nguyên `title`, `tldr`, `takeaways` của Coding Agent. Lỗi trích xuất đi qua các outcome `partial` và `failed` sẵn có, vốn đã giữ `ready` khi item có tóm tắt.
- Claim job `extract` không chuyển `NewsItem` sang `processing`, vì item đã đọc được ngay.
- Link trùng giữ hành vi cũ (`status: "duplicate"`), không ghi tóm tắt của Coding Agent đè lên item đã có.
- Luồng Web `/share`, cron RSS/TikTok và Gmail không có Coding Agent soạn tóm tắt nên giữ nguyên job `process` và tóm tắt bằng worker.

## Considered Options

- Coding Agent gửi kèm toàn bộ nội dung gốc rồi bỏ hẳn job: payload qua MCP lớn, Coding Agent phải tự trích xuất cả video/caption, và đi lệch nguyên tắc worker tự trích xuất của ADR-0016.
- Thêm cờ `skipSummarize` vào job `process` hiện có: worker cũ bỏ qua trường lạ và vẫn gọi LLM trong khoảng giữa hai lần deploy. Loại job mới chỉ được claim bởi worker khai báo `supportedKinds` có `extract`, nên worker cũ không bao giờ nhận nhầm.
- Dùng lại outcome `partial`: bắt buộc có `extractionError` và mang nghĩa trích xuất thất bại, sẽ ghi lỗi giả vào `IngestJob.lastError`.

## Consequences

- Capture từ Coding Agent tốn `0` LLM token phía server; snapshot R2 vẫn có như trước.
- Không có migration: `IngestJob.kind` là chuỗi tự do.
- Thứ tự deploy: Next.js trước, `news-ingest-worker` sau. Trong khoảng giữa, job `extract` nằm `pending` và item chưa có snapshot nhưng đã đọc được. Rollback worker chỉ để job `extract` chờ, không làm hỏng dữ liệu.
- Item do Coding Agent tóm tắt không có bản ghi `NewsItemAnalysis`; chạy lại phân tích từ Web vẫn tạo analysis như cũ và thay tóm tắt hiện hành.
