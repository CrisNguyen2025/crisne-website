# PLAN: Abot — trace đủ token IO và chuyển sang LLM rẻ nhất

- **Trạng thái:** `IN_PROGRESS` (Phase 1 `001` và Phase 2 `002` đã hoàn thành trên `feat/cgent-master-roadmap`; Phase 3 `003` sẵn sàng chạy live eval khi Owner cấp `OPENAI_COMPAT_API_KEY`)
- **Ngày lập:** 2026-12-01 · **Cập nhật:** 2026-12-06
- **Mốc codebase đối chiếu:** `main` @ `ef00547`
- **Phạm vi liên quan:** `roadmap-assistant-abot`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/DEPLOY_ENV.md`](../docs/DEPLOY_ENV.md), [`ADR-0004`](../docs/adr/0004-embeddings-always-gemini.md), [`.handoff/BACKLOG.md`](./BACKLOG.md)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Abot dùng LLM chat rẻ nhất vẫn qua được eval, không quan tâm provider. Muốn chọn đúng thì Langfuse phải ghi đủ token IO và tên model thật của **mọi** lệnh gọi LLM trong một turn. Kết quả kiểm chứng được: (1) Langfuse ghi đủ cost/turn; (2) eval router và RAG của model mới không thua baseline Gemini; (3) cost/turn giảm.
- **Ứng viên chính:** `qwen3.7-flash` (Alibaba Model Studio, Singapore). Giá $0.03 in / $0.13 out mỗi 1M token khi input ≤32K, theo [trang model](https://www.alibabacloud.com/help/en/model-studio/qwen3-7-flash). API OpenAI-compatible ([docs](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope)).

**Làm (In-Scope):**
- Ghi `usage_details` và model thật cho mọi lệnh gọi LLM chat của Abot (`roadmap-rag-assistant/`).
- Thêm provider `openai_compatible` (`langchain-openai`) vào `_PROVIDERS`. Một builder dùng chung cho Qwen, DeepSeek, DeepInfra, OpenRouter.
- Chạy eval so sánh với baseline, chốt model cho `LLM_MODEL`, `LLM_MODEL_ROUTER`, `LLM_FALLBACK_*`.

**Không làm (Out-of-Scope):**
- Embedding: giữ `gemini-embedding-001` theo ADR-0004.
- Cris AI (`lib/ai/*`): đang ngoài phạm vi theo `AGENTS.md`.
- `news-ingest-worker`: model tóm tắt và vision để plan sau (ghi vào BACKLOG khi plan này xong).
- Không đổi behavior của key rotation, circuit breaker, grounding.

---

## 2. Tiến độ Batch / Spec (`Living Progress`)

| Spec | Nhánh | Nội dung | Phụ thuộc | Trạng thái |
| :--- | :--- | :--- | :--- | :--- |
| `TASK-abot-cheap-llm-001` | `feat/cgent-master-roadmap` | Trace token IO cho mọi lệnh gọi LLM (`UsageCallback` + `real_model_name` + tách `cache_read` + `internal_trace_scope`) | — | `DONE` |
| `TASK-abot-cheap-llm-002` | `feat/cgent-master-roadmap` | Provider `openai_compatible` (`langchain-openai`, fallback `function_calling`) + env/docs | — | `DONE` |
| `TASK-abot-cheap-llm-003` | `feat/cgent-master-roadmap` | Eval so sánh live provider, đo cost/turn, chốt model trên Render | `001`, `002` | `READY_FOR_OWNER_KEY` |

Cả 3 phase nằm trên một nhánh, chỉ commit sau khi xong hết.

### Phase 1 — Trace token IO (`001`)

**Hiện trạng** (đọc code @ `ef00547`):
- `usage_from_langchain` ([observability.py:118](../roadmap-rag-assistant/rag_service/observability.py)) chỉ được gọi ở bước sinh câu trả lời chính (`core/generation/pipeline.py:342`) và bước draft lesson (`domains/roadmap/lesson_content.py:669`).
- Các lệnh gọi sau không ghi usage: router và verify System 2, entity extractor (`with_structured_output`), grounding (`pipeline.py:156`), query transform, rerank, memory extractor, linking advisor, quiz.
- Generation ghi `model=settings.llm_model`, tức là alias (`gemini-flash-latest`). Khi `KeyRotatingLLM` rơi sang model fallback thì trace vẫn ghi tên model chính.

**Cách làm:** ghi ở tầng model thay vì sửa từng chỗ gọi.
1. `observability.py`: thêm `UsageCallback(BaseCallbackHandler)`.
   - Trong `on_llm_end`, đọc `usage_metadata` và `response_metadata["model_name"]` của message.
   - Tạo một step `generation` con của turn hiện tại (`current_trace()`), có `model` (tên thật) và `usage_details`.
   - Không có turn trace thì không làm gì (fail-open như phần còn lại).
   - Bỏ qua run có tag `usage-traced` để không đếm trùng.
2. Builder (`_build_gemini`, `_build_groq`, sau này `_build_openai_compat` ở `domains/roadmap/agent.py`) truyền `callbacks=[UsageCallback()]` khi tạo model. Như vậy `with_structured_output`, `bind` và `KeyRotatingLLM` đều đi qua callback, kể cả model fallback.
3. Hai chỗ đã tự ghi usage (`pipeline.py`, `lesson_content.py`) gắn tag `usage-traced` cho lệnh gọi. Ngoài ra `model=` của step chính đổi sang model thật lấy từ `result.merged.response_metadata`.
4. Tên step: lấy `run_name` nếu có, không có thì dùng `llm-call`. Phase này không thêm `run_name` vào từng chỗ gọi.

**Test:**
- `tests/test_observability*.py`: dựng `LLMResult` giả, kiểm tra step được tạo đúng model và usage; kiểm tra tag `usage-traced` bị bỏ qua; kiểm tra không có trace thì không lỗi.
- Đọc một trace thật trên Langfuse (`/abot-trace-report`): tổng usage của turn phải gồm cả router và grounding.

### Phase 2 — Provider `openai_compatible` (`002`)

1. Thêm `langchain-openai` vào `requirements.txt` và `pyproject.toml`. **Chờ Q1.**
2. `config.py`: thêm `openai_compat_base_url`, `openai_compat_api_key`, `openai_compat_api_keys`.
3. `agent.py`: thêm `_build_openai_compat(model, reasoning_effort="")`.
   - Tạo `ChatOpenAI(base_url=…, api_key=…, model=…, temperature=PROFILE.temperature, max_retries, timeout=25.0, streaming=True, stream_usage=True, callbacks=[UsageCallback()])`.
   - Nhiều key thì bọc bằng `KeyRotatingLLM`, giống `_build_groq`.
   - Đăng ký vào `_PROVIDERS["openai_compatible"]`.
4. Model Studio cần `stream_options.include_usage` thì luồng stream mới trả usage ([docs streaming](https://www.alibabacloud.com/help/en/model-studio/stream)). `stream_usage=True` là cơ chế của `ChatOpenAI` để bật tuỳ chọn này; cần test xác nhận.
5. `context_usage.py` `MODEL_WINDOWS`: thêm dòng cho `qwen` sau khi xác nhận context window trên trang model. Nếu không thì dùng `LLM_CONTEXT_WINDOW`.
6. Docs: `docs/DEPLOY_ENV.md` (bảng Render), `roadmap-rag-assistant/.env.example`, bảng env trong `README.md`. Doctor `BE-ENV-DOC` sẽ bắt nếu thiếu.

**Rủi ro cần xác nhận trong phase này:**
- **Structured output:** `ChatOpenAI.with_structured_output` mặc định dùng `json_schema`, nhưng Model Studio có thể chỉ hỗ trợ function calling. Nếu entity extractor hoặc router lỗi thì builder phải ép `method="function_calling"`. Không sửa từng chỗ gọi.
- **Host:** trang chat dùng `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`, trang batch dùng `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` ([OpenAI-compatible Chat](https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-chat-completions)). Vì vậy base URL đặt bằng env, không hardcode.
- **Thinking mode:** cần xác nhận Qwen Flash có tự bật thinking hay không. Nếu có thì output token tăng, cần tắt qua `extra_body`.

**Test:** unit test builder (thiếu key thì trả `None`, nhiều key thì trả `KeyRotatingLLM`, provider lạ thì chạy offline như cũ). Pytest toàn bộ.

### Phase 3 — Eval và chốt model (`003`)

1. Langfuse: Owner thêm model definition `qwen3.7-flash` với giá $0.03 / $0.13 để Langfuse tự tính cost. Đây là thao tác thủ công trên UI.
2. Chạy baseline Gemini, rồi chạy `LLM_PROVIDER=openai_compatible LLM_MODEL=qwen3.7-flash`:
   - `python -m evals validate`, `router-check`, `evals.router.holdout`, `evals.router.confuse`
   - Kiểm tra tỷ lệ structured output bị lỗi (`missed_structure`) và độ trễ.
3. Đo cost/turn trên Langfuse với khoảng 20 turn đại diện. Kiểm tra tỷ lệ turn có input >32K, vì vượt ngưỡng đó thì giá lên $0.10 / $0.40.
4. Chốt cấu hình:
   - `LLM_MODEL`
   - `LLM_MODEL_ROUTER`: có thể dùng model rẻ hơn nữa.
   - `LLM_FALLBACK_PROVIDER=google_genai`: giữ free tier làm dự phòng.
5. Test thủ công theo `tests/manual/README.md` cho chat RAG và luồng CUD có preview/confirm. Ghi kết quả vào kịch bản.
6. Ứng viên dự phòng nếu Qwen không qua eval: DeepSeek V4 Flash, dùng cùng builder và chỉ đổi env.

---

## 3. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

Kết luận: 🟡 **CẢI THIỆN**. Không vi phạm ADR hay Glossary. Có điều kiện: cần đồng ý thêm dependency (Q1) và phải qua eval ở phase 3.

| Kiểm tra | Trạng thái | Chi tiết / Yêu cầu đồng bộ |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | Tuân thủ | Không ADR nào khoá LLM chat. ADR-0004 chỉ khoá embedding và plan không đụng. Quyền Owner/Visitor không đổi. |
| **Glossary** | Tuân thủ | `yarn intel how-to-sync` không phát hiện từ cấm. |
| **Dual-Service / RAG** | Không | Schema `/health` (`llm_model: str`) không đổi. Next.js proxy không đổi. |
| **Database & Turso** | Không | — |
| **Env & Docs** | Bắt buộc | Thêm `OPENAI_COMPAT_*` vào `docs/DEPLOY_ENV.md`, `.env.example`, `README.md`. |
| **Code Intel & Doctor** | Bắt buộc | Cập nhật `cris-workspace-map.json`: stack (provider mới) và flow `FLOW_ABOT_CHAT_QUERY`. Chạy `yarn intel status` và `yarn doctor --since HEAD --check`. Doctor `--scope rag` @ `ef00547`: 0 bug, 0 risk, 1 nit ruff. |

**Code intel spec (dự kiến):**
```json
{
  "newEntryPoints": [],
  "newExecutionFlows": [],
  "updatedDataModels": [],
  "updatedStack": ["LLM chat Abot: google_genai | groq | openai_compatible (langchain-openai)"],
  "updatedFlows": ["FLOW_ABOT_CHAT_QUERY: mọi lệnh gọi LLM ghi generation + usage qua UsageCallback"]
}
```

---

## 4. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | Tiêu chí chọn model | LLM rẻ nhất adapt được, không quan tâm provider | `2026-12-01`, chat |
| 2 | Thứ tự làm | Trace token trước, đổi provider sau | `2026-12-01`, đề xuất được duyệt ("Lên plan đi") |
| Q1 | Thêm dependency `langchain-openai` | **Chờ chốt** | `AGENTS.md`/CLAUDE.md: không thêm dependency khi chưa hỏi |
| Q2 | Lệnh gọi LLM ngoài turn chat (internal `match-lessons*`, `suggest-news-groups`) có tạo trace riêng không | **Chờ chốt**. Mặc định: không ghi, phase 1 chỉ ghi lệnh gọi trong turn | Không có `current_trace()` nên callback không làm gì |
| Q3 | Tên provider và env | Đề xuất `openai_compatible` + `OPENAI_COMPAT_BASE_URL`/`_API_KEY`/`_API_KEYS` (generic, không gắn với Qwen) | Đổi provider sau này chỉ cần đổi env |

---

## 5. Phát hiện Thực tế & Ghi chú Verify (`Surprises & Discoveries`)

- `llm_keys.py:24`: gpt-oss trên Groq bỏ qua structured output ở khoảng một nửa số lệnh gọi router. Vì vậy phase 3 phải đo tỷ lệ `missed_structure` của model mới.
- `docs/DEPLOY_ENV.md:128` lấy ví dụ `llama-3.3-70b-versatile`, nhưng Groq đã ngừng model này từ 2026-08-16 ([deprecations](https://console.groq.com/docs/deprecations)). Sửa ví dụ này ở phase 2 khi đụng tới file.
- Giá trên các blog tổng hợp không khớp nhau. Chỉ dùng giá trên trang chính thức của provider để tính cost trong Langfuse.
