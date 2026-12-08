---
status: accepted
---

# Tách Mặt phẳng Đọc / Ghi (Agent CQRS): Cbot Chuyên Read-Only RAG, Coding Agent IDE + `cgent-mcp` Phụ trách Ghi & `replace_h2`

Thay và mở rộng ADR-0030 (đồng thời điều chỉnh phạm vi thực thi `Change` qua chat của ADR-0001, ADR-0012, ADR-0020 và ADR-0021). Từ 2026-12-08, CGent áp dụng mô hình **tách mặt phẳng Đọc / Ghi (Agent CQRS)**: gom toàn bộ chi phí suy luận và biên soạn tri thức về **Coding Agent trên IDE** thông qua `packages/cgent-mcp` (`0` server LLM token), đưa **`Roadmap Assistant` (`Cbot`)** về vai trò **Read-only RAG & Ôn tập** để cắt giảm chi phí token máy chủ, triệt tiêu lỗi nhận nhầm lệnh ghi khi tra cứu và nâng cao chất lượng tài liệu dài hạn.

Toàn bộ bất biến bảo mật và dữ liệu của `ADR-0002`, `ADR-0005`, `ADR-0010`, `ADR-0014`, `ADR-0017`, `ADR-0019`, `ADR-0022` và `ADR-0027`..`ADR-0029` được giữ nguyên (`x-admin-key`, `Actor = Owner`, cách ly `Visitor` và `Publication` `/p/<token>`, khoá `confirmDelete = true` / `confirmOverwrite = true`).

## Sơ đồ Kiến trúc Đọc / Ghi (Agent CQRS)

```mermaid
flowchart LR
    Web["Web & Mobile PWA (/news, Lesson Reader)"] -->|"Hỏi đáp RAG, /digest, /radar, /quiz FSRS"| Cbot["Cbot Read-Only RAG (roadmap-rag-assistant)"]
    Web -->|"Save/Dismiss/Archive, Lesson Status, Source (0 LLM)"| Gateway["Next.js API Gateway (/api/v1/*, /api/news/*)"]
    IDE["Coding Agent IDE + cgent://contracts/editorial"] -->|"Chưng cất replace_h2 & CRUD (0 LLM Server)"| MCP["packages/cgent-mcp (stdio)"]
    MCP -->|"x-admin-key + Zod + validateLessonMarkdown"| Gateway
    Gateway -->|"Atomic Tx + Provenance Markers"| Turso[("Turso SQLite + R2 Snapshot")]
    Gateway -.->|"after(notifyRoadmapChanged)"| Cbot
```

## Quyết định

- **Chuyển `Cbot` (`roadmap-rag-assistant/`) sang chế độ Read-only mặc định (`CBOT_READONLY_MODE=true`):**
  - Vô hiệu hoá nhánh Chat `Change` (`ROADMAP_CUD`, sửa mục, sửa tên/nội dung `Lesson`, *Concept Promotion*, `/draft`, `/remember`, trích xuất ngầm `OwnerMemory` sau lượt chat, tổng hợp quan sát LLM và `/internal/draft-news-lesson`) ngay trước khi gọi `IntentRouter` System 2 Verifier hay `StructuredEntityExtractor` (**0 LLM write token** phía server). Các câu lệnh ghi từ `Owner` nhận phản hồi điều hướng ngắn gọn sang Coding Agent (`cgent` MCP) hoặc Web UI; `Visitor` tiếp tục nhận `OWNER_ONLY_MESSAGE`.
  - Định tuyến gom cụm `/internal/match-lessons-batch` và `/internal/suggest-news-groups` chỉ sử dụng vector cosine similarity và phân loại xác định (deterministic tag fallback), không gọi LLM đặt tên cụm.
  - Giữ lại ngoại lệ không tốn LLM trên `/quiz`: `Owner` vẫn có thể hoàn thành Active Recall Quiz trên Web/Mobile và bấm xác nhận cập nhật 3 trường lịch ôn tập FSRS-lite (`markReviewed` / `Lesson Status -> known`) do thao tác này không gọi LLM soạn thảo và không sửa nội dung `Lesson` hay kích hoạt re-index RAG (`ADR-0010`, `ADR-0025`).
  - Duy trì lộ trình an toàn 2 pha: Pha 1 dùng cờ cấu hình `CBOT_READONLY_MODE` (mặc định `true` trên cả Next.js lẫn Python) để ngắt hoàn toàn chi phí LLM ghi mà không làm gãy ngay các bộ kiểm thử CUD cũ; Pha 2 (xoá code CUD Python và wizard bản nháp sau thời gian kiểm chứng thực tế) được theo dõi độc lập.

- **Coding Agent IDE + `packages/cgent-mcp` làm mặt phẳng Ghi & Biên tập chính (`0` token server):**
  - Đảo mặc định `useCbotDraft` của `cgent_distill_news_to_lesson` từ `true` sang `false`: Coding Agent đọc tin qua `cgent_list_news` và đọc bài đích qua `cgent_get_lesson`, tự biên soạn cấu trúc `draft.sections` khớp `cgent://contracts/editorial` rồi gọi thẳng `/api/news/process-batch` thông qua chốt chặn cục bộ `validateLessonMarkdown`.
  - Hỗ trợ tự nhiên mô hình **`1 News -> N Lessons`**: một `NewsItem` chạm nhiều `Topic` hoặc nhiều `Lesson` được Coding Agent phân bổ qua nhiều lần gọi `cgent_distill_news_to_lesson` mà không bị ràng buộc gom duy nhất `N News -> 1 Lesson` như Web UI cũ.

- **Bổ sung chế độ viết lại từng mục `replace_h2` bảo toàn `Provenance` (`ADR-0017`):**
  - Mở rộng `DraftSectionSchema` (`lib/provenance/schemas.ts`), `mergeDraftIntoContent` / `replaceH2Section` (`lib/provenance/lesson-merge.ts`) và `cgent_save_lesson` (`writeMode = "replace_h2"` kèm `targetSectionH2`) để viết lại trọn vẹn phần thân bên dưới một tiêu đề `## H2` thành tài liệu evergreen thay vì nối đuôi theo thời gian.
  - Thao tác `replace_h2` giữ nguyên thẻ `<h2>...</h2>` gốc (bảo toàn anchor `#headingSlug` của `ADR-0014`) và giữ nguyên toàn bộ marker `<span data-provenance-ref>` của các mục `## H2` khác; mọi bản ghi `KnowledgeProvenance` ở phần văn bản cũ bị thay thế không bị xoá mà chuyển sang khu vực *"Nguồn tham khảo của bài"* (`orphans`, đúng bất biến 4 của `ADR-0017`). Nếu không tìm thấy `H2` khớp, hệ thống fallback an toàn sang nối mục mới và trả tên vào `relocatedSections`.

- **Tinh gọn Web & Mobile `/news` thành Triage + Staging Buffer `0`-LLM:**
  - Giao diện `/news` và `ProcessNewsSheet` giữ trọn trải nghiệm 1 chạm trên di động (`Lưu`, `Bỏ qua`, `Lưu trữ nhanh` không LLM), bổ sung nút **1 chạm sao chép lệnh `cgent`** (kèm ID tin, tiêu đề và gợi ý `Topic`/`Lesson`) để dán vào Coding Agent IDE, cùng lựa chọn gắn bản thô `0`-LLM không gọi `/api/news/draft-lesson`. Trên Next.js, `/api/news/draft-lesson` trả ngay `mode="raw"` trong `0ms` khi `CBOT_READONLY_MODE` bật.

## Considered Options

- **Xoá cứng toàn bộ module CUD Python (`commands.py`, `lesson_content.py`, `verifier.py`, `write_gate.py`) và wizard Web ngay trong 1 đợt:** giảm nhanh dung lượng code nhưng buộc phải viết lại đồng loạt tập đánh giá router hiện hữu và bỏ mất chốt quay lui nhanh bằng biến môi trường trong tuần đầu vận hành. Được tách thành Pha 2 sau khi Pha 1 vận hành ổn định.
- **Giữ Cbot tự soạn bài nháp `/draft` và `/internal/draft-news-lesson` cho Web/Mobile:** tiếp tục tiêu tốn LLM token phía server, chịu giới hạn timeout 25s–60s (`ADR-0001`) và cho chất lượng biên tập kém ổn định hơn model frontier trên IDE khi cập nhật các bài học có sẵn bằng `replace_h2`.

## Consequences

- Chi phí LLM phía server cho toàn bộ thao tác ghi, biên tập bài học và phân loại cụm `/news` giảm về **0**.
- Rủi ro Indirect Prompt Injection từ dữ liệu ngoài (`/news`, `/gmail`) tác động tới ghi DB qua Cbot giảm về **0** theo nguyên tắc tối thiểu đặc quyền (*Least Privilege*).
- Trên thiết bị di động (không có IDE Coding Agent), `Owner` dùng `/news` để lọc và tích luỹ vào hàng đợi `Saved` (hoặc nén nhanh vào `Archive`), sau đó xử lý chưng cất hàng loạt bằng một câu lệnh `cgent` khi ngồi trên máy tính.
- Bổ sung biến môi trường tuỳ chọn `CBOT_READONLY_MODE` (mặc định `true`) trong `docs/DEPLOY_ENV.md`.
