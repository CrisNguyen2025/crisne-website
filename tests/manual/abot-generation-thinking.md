# Reasoning của model khi soạn câu trả lời (Owner-only)

Phạm vi: khi model generation là reasoning model (gpt-oss trên Groq), reasoning được stream qua SSE `event: thinking` (chỉ Owner) và hiện trong step "Soạn câu trả lời". Contract: `roadmap-rag-assistant/rag_service/steps.py`. Code: `core/generation/generate.py`, `pipeline.py`, `delivery.py` (`thinking_event`), `api/routes.py`; SDK `toStepItems`, `ToolStepRow`, `MessageList`.

Test tự động: `roadmap-rag-assistant/tests/test_generation_thinking.py`, `tests/unit/assistant-steps.test.ts`.

## Cases

| Case | Bước | Kỳ vọng |
|---|---|---|
| G1 | Owner hỏi một câu kiến thức (đi qua LLM generation) | SSE có `event: thinking` trước `event: token`; câu trả lời không chứa reasoning |
| G2 | Visitor hỏi cùng câu | Không có `event: thinking` |
| G3 | Owner mở timeline, mở rộng "Soạn câu trả lời" sau khi xong | Thấy reasoning, xuống dòng đúng |
| G4 | Owner mở timeline trong lúc model đang nghĩ | Reasoning hiện trực tiếp dưới dòng đang chạy |

## Ghi kết quả

### Lần chạy 1 — 2026-12-02 (chưa commit, trên `7c4d9b1`)

- Môi trường: `dev-local` (Next.js 3334, SQLite `prisma/dev.db`, Owner nhờ `DEV_OWNER_BYPASS`) + `rag` (8000), `LLM_PROVIDER=groq`, `openai/gpt-oss-120b`. Trang `/ai-architecture` (trang chủ 500 vì `prisma/dev.db` thiếu cột `NewsItem.archivedAt`, không liên quan).

| Case | Kết quả | Bằng chứng |
|---|---|---|
| G1 | Pass | Gọi `/api/roadmap-assistant/chat/stream` ("nên chọn cái nào giữa hai cách đó cho dự án nhỏ"): 372 event `thinking` (block 8 → trước token đầu ở block 380); câu trả lời tiếng Việt, không lẫn reasoning |
| G2 | Chỉ có test tự động | `test_visitor_never_gets_reasoning`; chưa chạy live với `dev-local-visitor` |
| G3 | Pass | "Khi nào nên dùng sub-agent thay vì compaction?": mở rộng "Soạn câu trả lời · AI tổng hợp" thấy reasoning tiếng Anh, nhiều đoạn |
| G4 | Không test được | Pha nghĩ ~1s, khối timeline đóng mặc định nên không kịp mở; logic có test `toStepItems` + `showBody` khi `running` |

Ghi chú: reasoning nhắc tới chỉ dẫn nội bộ của prompt (ví dụ quy tắc `<sources>`, id tài liệu), xác nhận cần giữ Owner-only. Reasoning dài, server không giới hạn độ dài.

Bổ sung cùng ngày: khung chi tiết của step có `max-h-48 overflow-y-auto overscroll-contain` (`ToolStepRow`). Kiểm tra lại G3: khung cao 192px (`scrollHeight` 727), cuộn bên trong, dòng "Kiểm tra câu trả lời" vẫn hiện ngay dưới. Pass.
