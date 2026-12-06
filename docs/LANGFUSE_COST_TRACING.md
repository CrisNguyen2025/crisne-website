# Langfuse: trace token và cost của Abot

- **Trạng thái:** `IMPLEMENTED` (đã triển khai G1–G3 & G5 trên nhánh `feat/cgent-master-roadmap`; model definitions trên Langfuse UI do Owner đối chiếu khi cấu hình provider mới)
- **Cập nhật:** 2026-12-06 · đối chiếu `feat/cgent-master-roadmap`, `langfuse` Python SDK 5.0.1
- **Phạm vi:** Abot (`roadmap-rag-assistant/`). Cris AI nằm ngoài phạm vi.
- **Việc liên quan:** [`.handoff/PLAN-abot-cheap-llm.md`](../.handoff/PLAN-abot-cheap-llm.md) (đổi model rẻ hơn, đang hoãn tới khi doc này được chốt)

Mục tiêu: trước khi đổi model, phải đọc được trên Langfuse con số **cost của một turn, của một session, và theo từng model**, và phải tin được các con số đó. Doc này ghi lại cách Langfuse tính cost, cách Abot đang gửi dữ liệu, những chỗ con số đang sai hoặc thiếu, và các câu hỏi còn mở.

---

## 1. Data model của Langfuse

```mermaid
flowchart TD
  S["Session<br/>(session_id = thread_id của Abot)"] -->|1..n| T["Trace<br/>(1 turn chat)"]
  T --> R["Observation gốc: agent 'roadmap-assistant'"]
  R --> G["generation<br/>(LLM call: model + usage → cost)"]
  R --> E["embedding<br/>(model + usage → cost)"]
  R --> SP["span / tool / retriever ...<br/>(không có cost)"]
```

| Khái niệm | Langfuse định nghĩa | Abot đang dùng |
| :--- | :--- | :--- |
| **Session** | Nhóm các trace lại với nhau, ví dụ một thread chat ([sessions](https://langfuse.com/docs/observability/features/sessions)) | `session_id` = `thread_id`. Next.js proxy gắn thread này theo actor (`app/api/roadmap-assistant/[...path]/route.ts:85`) |
| **Trace** | Một request: tập các observation có chung `trace_id` ([data model](https://langfuse.com/docs/observability/data-model)) | **1 trace = 1 turn chat** (`traced_turn`, `rag_service/observability.py:206`) |
| **Observation** | Một bước trong trace. Có các loại `span`, `generation`, `embedding`, `agent`, `tool`, `retriever`, ... ([observation types](https://langfuse.com/docs/observability/features/observation-types)) | Gốc là `agent`. Bên dưới có `span` (router, retrieval, memory), `tool`, và `generation` (câu trả lời, draft lesson) |

**Quy tắc quan trọng nhất:** Langfuse chỉ tính cost trên observation loại **`generation`** và **`embedding`**. Các loại khác không mang usage hay cost ([token & cost tracking](https://langfuse.com/docs/observability/features/token-and-cost-tracking), mục Troubleshooting). Một `span` có gọi LLM bên trong nhưng không tạo `generation` sẽ **không được tính tiền**.

## 2. Langfuse tính cost thế nào

Nguồn cho cả mục này: [token & cost tracking](https://langfuse.com/docs/observability/features/token-and-cost-tracking).

1. **Usage** là số token chia theo loại, gửi trong `usage_details`. Ví dụ `{"input": 1200, "output": 300}`. Nếu không gửi `total` thì Langfuse tự cộng các loại lại. Langfuse **không tự đếm token** từ input/output text, nên không gửi usage thì không có cost.
2. **Cost** có hai cách:
   - **Ingested:** client tự gửi `cost_details`, giá trị này luôn được ưu tiên.
   - **Inferred:** Langfuse lấy usage nhân với giá trong *model definition*.
3. **Chọn model definition:** Langfuse so trường `model` của generation với `match pattern` (regex Postgres) của từng definition. Thứ tự ưu tiên là Project > Organization > mặc định của Langfuse. Nếu tên model gửi lên không khớp definition nào thì cost bằng 0 dù đã có usage.
4. **Pricing tiers:** một definition có thể có nhiều mức giá. Mỗi mức có điều kiện dựa trên usage, ví dụ `input > 32000`. Mức nào khớp trước thì được dùng. Cách này mô tả được giá theo bậc như của Qwen (≤32K và >32K).
5. **Các loại usage phải tách rời nhau:** `input` không được bao gồm các loại con `input_*` như cached, và tương tự với `output`. Langfuse chỉ tự tách cho đúng khi usage gửi theo schema của OpenAI hoặc OTel. **`usage_details` dạng phẳng được lưu nguyên**, Langfuse không tự trừ.
6. Một loại usage (ví dụ cache read) chỉ được tính tiền khi model definition có giá cho đúng key đó.
7. **Giá được chốt lúc ingest:** đổi giá trong definition chỉ áp dụng cho các generation gửi lên sau đó.

## 3. Hiện trạng của Abot

| Lệnh gọi trong một turn | Loại observation | Có usage? | `model` ghi gì | Vị trí |
| :--- | :--- | :--- | :--- | :--- |
| Sinh câu trả lời chính | `generation` | ✅ | `settings.llm_model` (alias) | `rag_service/core/generation/pipeline.py:327` |
| Draft lesson | `generation` | ✅ | `settings.llm_model` (alias) | `rag_service/domains/roadmap/lesson_content.py:659` |
| Router / verify khi ghi (System 2) | `span` `intent-router` | ❌ | — | `rag_service/domains/roadmap/agent.py:987` |
| Entity extractor (structured output) | không có | ❌ | — | `rag_service/domains/roadmap/router/entity_extractor.py:216` |
| Grounding (kiểm câu trả lời) | không có | ❌ | — | `rag_service/core/generation/pipeline.py:156` |
| Query transform, rerank | không có | ❌ | — | `rag_service/core/prompting.py:134` |
| Memory extractor, linking advisor, quiz | `span` hoặc không có | ❌ | — | `core/memory/extractor.py:398`, `domains/roadmap/linking_advisor.py:911`, `domains/roadmap/quiz_commands.py:342` |
| Embedding câu hỏi (`gemini-embedding-001`) | không có | ❌ | — | `rag_service/core/retrieval/hybrid.py` |

Usage được đổi từ `usage_metadata` của LangChain sang key của Langfuse trong `usage_from_langchain` (`rag_service/observability.py:118`):

```
input  ← input_tokens
output ← output_tokens
total  ← total_tokens
cache_read_input_tokens ← input_token_details.cache_read
```

## 4. Các chỗ con số đang sai hoặc thiếu

| # | Vấn đề | Hệ quả trên Langfuse | Độ chắc chắn |
| :--- | :--- | :--- | :--- |
| G1 | Chỉ 2 trong khoảng 8 loại lệnh gọi LLM có `generation` | Cost của turn **thấp hơn thực tế**. Turn nào có router, grounding hay extractor thì thiếu nhiều nhất | Chắc chắn (đã đọc code) |
| G2 | `model` ghi alias `gemini-flash-latest`, và vẫn ghi tên này khi `KeyRotatingLLM` đã rơi sang model fallback | Có thể không khớp model definition nào nên cost = 0. Không tách được cost theo model thật | Cần mở một generation trên UI xem cost có ra không |
| G3 | Gửi cả `input` (theo LangChain thì **đã bao gồm** token cached) lẫn `cache_read_input_tokens` dưới dạng `usage_details` phẳng | Token cached bị **đếm hai lần** trong `total`. Ngoài ra phần cached bị tính theo giá input đầy đủ | Đã chắc về định nghĩa: docstring của `UsageMetadata.input_tokens` trong `langchain_core` (bản trong `.venv`) ghi là tổng của mọi loại input token. Còn cần xem một trace thật có `cache_read` để biết mức ảnh hưởng |
| G4 | Embedding không có observation `embedding` | Thiếu cost embedding. Có thể nhỏ, nhưng hiện không đo được | Chắc chắn |
| G5 | Các lệnh gọi LLM ngoài turn chat (internal `match-lessons*`, `suggest-news-groups`) không có `current_trace()` | Hoàn toàn không xuất hiện trên Langfuse | Chắc chắn |

## 5. Câu hỏi cần làm rõ trước khi đổi model

**Trên Langfuse (Owner kiểm trên UI hoặc docs):**
- [ ] **Q-L1.** Cost của một trace có đúng bằng tổng cost các `generation` và `embedding` bên trong không? Xem ở đâu (cột Cost trong danh sách Traces)? Các trang docs đã đọc chưa ghi rõ quy tắc cộng dồn.
- [ ] **Q-L2.** Cost của một session xem ở đâu và tính thế nào? Trang [sessions](https://langfuse.com/docs/observability/features/sessions) chưa nói tới cost.
- [ ] **Q-L3.** Lọc cost theo `session_id` được không, qua Dashboard hay Metrics API? Trang [token & cost tracking](https://langfuse.com/docs/observability/features/token-and-cost-tracking) mới nêu lọc theo user và tags.
- [ ] **Q-L4.** Generation đang ghi `gemini-flash-latest` có ra cost không? (Trả lời câu này là chốt được G2.)
- [ ] **Q-L5.** Langfuse project đã có model definition tự tạo nào chưa (Project Settings > Models)?

**Về thiết kế (Owner chốt):**
- [ ] **Q-D1.** Đơn vị cần theo dõi là gì: cost/turn, cost/session, cost/ngày, hay cả ba? Có cần tách theo `answer_mode` hoặc nhánh router không? (Hai giá trị này đã có trong metadata của trace gốc qua `trace.flags`.)
- [ ] **Q-D2.** Lệnh gọi LLM ngoài turn (G5) có cần trace riêng không? Nếu có thì đặt tên trace và tag thế nào để không lẫn với turn chat?
- [ ] **Q-D3.** Cost do Langfuse tự suy ra từ model definition (inferred), hay code tự tính rồi gửi `cost_details` (ingested)? Đề xuất: **inferred**, để giá chỉ nằm ở một chỗ trên Langfuse và không phải hardcode giá trong code.
- [ ] **Q-D4.** Có cần trace embedding không (G4), hay bỏ qua vì cost nhỏ?

## 6. Giải pháp đã triển khai

Chi tiết triển khai (Phase 1A của [`PLAN-cgent-master-roadmap.md`](../.handoff/PLAN-cgent-master-roadmap.md) & [`PLAN-abot-cheap-llm.md`](../.handoff/PLAN-abot-cheap-llm.md)):

- **G1, G2 (`UsageCallback` + `real_model_name`):** `UsageCallback` (`rag_service/observability.py`) gắn trực tiếp vào `_build_gemini`, `_build_groq`, và `_build_openai_compat` trong `domains/roadmap/agent.py`. Mọi lệnh gọi LLM (router, System 2 verify, entity extractor `with_structured_output`, grounding, query transform, rerank, memory extractor, linking advisor, quiz, và model fallback qua `KeyRotatingLLM`) đều tự sinh observation `generation` có tên model thật (`real_model_name`) và `usage_details`. Các luồng stream đã tự mở step `generation` (`pipeline.py`, `lesson_content.py`, `news_lesson_draft.py`) gắn tag `usage-traced` (`USAGE_TRACED_TAG`) để không đếm trùng.
- **G3 (Tách `cache_read` khỏi `input`):** `usage_from_langchain` gửi `input = max(0, input_tokens - cache_read)` và `cache_read_input_tokens = cache_read`, tránh nhân đôi `total` và tránh tính token cached theo đơn giá input đầy đủ.
- **G5 (`internal_trace_scope`):** các route nội bộ ngoài turn chat (`/internal/match-lessons`, `/internal/match-lessons-batch`, `/internal/suggest-news-groups`, `/internal/ask-news-context`) bọc trong `internal_trace_scope` với tag `internal` để tách biệt khỏi trace hội thoại `chat`.
- **Worker telemetry:** `news-ingest-worker` trả kèm `llmUsage` trong `JobCompleteReadyPayload` và lưu vào `summaryJson.meta.llmUsage` của `NewsItem`.
- **Model definition (thao tác của Owner trên Langfuse UI):** tạo definition cấp Project cho từng model thật đang dùng (`qwen3.7-flash`, `deepseek-chat`, `gemini-2.5-flash`, ...) kèm pricing tier nếu provider tính giá theo bậc.
