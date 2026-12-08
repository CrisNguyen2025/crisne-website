---
status: superseded by ADR-0031
---

# Hợp đồng Biên tập CGent qua MCP Resource (`cgent://contracts/editorial`), Runtime Guard và Ủy quyền Cbot Draft

Thay ADR-0029. Ngày 2026-12-07, khi dùng Coding Agent trên IDE để biên soạn hàng loạt `Lesson` và chưng cất `/news` cho `Topic` mới, `Owner` nhận thấy nếu để Agent tự suy đoán bài khớp và tự viết nháp theo văn phong mặc định của LLM thì chất lượng tóm tắt/biên tập dễ lệch khỏi chuẩn súc tích không-AI-slop của `Cbot` (`lesson_content.py`, `news_lesson_draft.py`) và `news-ingest-worker` (`summarizer.py`).

Toàn bộ kiến trúc 16 tools, phân quyền Gateway `x-admin-key` (`Actor = Owner`), bảo vệ `Provenance`, khóa `confirmDelete = true` và ranh giới cấm mở `Publication` (`/p/<token>`) / OAuth token của ADR-0027..0029 được giữ nguyên.

## Quyết định

- **Không mở `/llms.txt` công khai cho hợp đồng nội bộ; xuất qua MCP Resource `cgent://contracts/editorial`:**
  - `public/llms.txt` giữ nguyên đúng thông điệp từ chối công khai theo ADR-0022.
  - Đóng gói hợp đồng cấu trúc `Lesson` (3 khung `## H2` `standard` / `comparison` / `implementation`, ngân sách `400-800` từ, đoạn văn `<= 900` ký tự cho chunk vector 3072d, Lexical Callout) và bộ quy tắc văn phong kỹ sư chống AI-slop của `summarizer.py` vào `packages/cgent-mcp/src/editorial-contract.ts`, đăng ký thành MCP Resource tĩnh `cgent://contracts/editorial` (`mimeType = "text/markdown"`). Mọi IDE nối MCP `cgent` đều đọc được hợp đồng ở độ trễ `0ms` mà không mở bề mặt HTTP công khai.
- **Chốt chặn Runtime `validateLessonMarkdown` trên `cgent_save_lesson`:**
  - Kiểm tra ngay trên văn bản ngoài fenced code blocks trước khi gửi request lên Gateway: từ chối cứng (`isError = true`) nếu có thẻ hệ thống nội bộ (`<owner_memory>`, `<system>`, `<prompt>`, ...), chuỗi giữ chỗ (`TODO:`, `[điền vào đây]`, `: ...`), lộ secret/private key, hoặc bài đầy đủ (`create` / `replace`) thiếu tiêu đề `## H2` / `### H3`.
  - Trả mảng cảnh báo `editorialWarnings` nếu phát hiện mẫu mở/kết dàn dựng, đối lập giả, từ ngữ thổi phồng PR, dấu gạch ngang dài (`—`) hoặc vượt xa ngân sách từ của Cbot.
- **Ủy quyền đối chiếu và dựng bản nháp `/news` -> `Lesson` trực tiếp cho `Cbot`:**
  - Mở rộng `cgent_distill_news_to_lesson` hỗ trợ `action = "match"` gọi `POST /api/news/match-batch` để lấy điểm tương đồng vector, `recommendedAction` và các cờ `duplicateWarning`, `versionUpdateHint`, `contradictionWarning` từ Linking Advisor của Cbot.
  - Khi thực thi `create_lesson` hoặc `append_to_lesson` mà không truyền tay `draft`, `cgent-mcp` tự nạp `takeaways` của `NewsItem` (nếu bỏ trống `statements`) và gọi `POST /api/news/draft-lesson` (`abot-news-lesson-draft v1.1`) để chính Cbot gộp ý, lọc bỏ các ý đã có trong bài (`skipped: covered_in_lesson`), sinh `draftMeta.traceId` cho Langfuse rồi mới ghi qua `POST /api/news/process-batch` (tự fallback về chế độ raw statements nếu tiến trình Python đang ngủ).

## Considered Options

- **Đặt hợp đồng biên tập và cây danh mục lên `https://crisne.blog/llms.txt` công khai:** mâu thuẫn trực tiếp với ADR-0022 (site chỉ dành cho `Owner`, `middleware.ts` chặn mọi đường dẫn ngoài `/login` và `/p/<token>`), đồng thời không có cơ chế kiểm tra/chặn thực thi lúc ghi bài.
- **Nhồi toàn bộ quy tắc văn phong dài vào thân chính của `SKILL.md` luôn nạp ở mọi lượt chat:** gây lãng phí context token cho ~80% các lượt chỉ tra cứu nhanh (`cgent <từ khoá>`, xem queue, duyệt `/news`); tách sang `references/EDITORIAL_CONTRACT.md` kết hợp MCP Resource `cgent://contracts/editorial` đạt đúng chuẩn Progressive Disclosure.

## Consequences

- `packages/cgent-mcp` giữ nguyên bộ 16 tools gọn nhẹ, bổ sung 1 MCP Resource `cgent://contracts/editorial` làm nguồn sự thật tự mô tả cho mọi MCP client.
- Luồng tích hợp `/news` từ IDE đi qua đúng chuỗi `match-batch` -> `draft-lesson` -> `process-batch` giống hệt Web UI của CGent, bảo toàn cả deduplication `covered_in_lesson` lẫn điểm đánh giá `draftMeta` trên Langfuse.
