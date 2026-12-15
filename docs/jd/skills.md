# Danh mục mã kỹ năng cho JD

Mỗi JD gọi cùng một kỹ năng bằng nhiều tên. Danh mục này quy các tên đó về một mã, để đếm được kỹ năng nào thị trường hỏi nhiều và kỹ năng nào CGent chưa có Lesson.

## Danh mục

Độ phủ tính theo **bài chính** của mỗi mã:

- `đủ`: bài chính đã có nội dung trong CGent.
- `nháp`: đã viết trong `docs/drafts/`, chưa nạp vào CGent.
- `mỏng`: bài chính chỉ có một câu mô tả.
- `chưa có`: chưa có Lesson nào làm bài chính.

Độ phủ đo ngày 2026-12-15 trên dữ liệu local (`roadmap-rag-assistant/evals/corpus`), **chưa đối chiếu với production**. Các id là `lessonId` local; bài mới chưa có id thì trỏ tới file nháp.

| Mã | Kỹ năng | Tên thường gặp trong JD | Bài chính | Bài liên quan | Độ phủ |
|---|---|---|---|---|---|
| `PYTHON` | Python | Python | [nháp 07](../drafts/ai-engineer-dot-2/07-python-cho-ai-engineer.md) |  | nháp |
| `BACKEND-API` | Xây API và tích hợp AI vào backend | RESTful API, FastAPI, backend integration | [nháp 08](../drafts/ai-engineer-dot-2/08-fastapi-cho-ai-service.md) | `be-item-05`, `be-item-06`, `prod-core-04`, `prod-core-05` | nháp |
| `DATA-PIPELINE` | Pipeline dữ liệu cho AI | data pipeline, ETL, ingestion | `kb-core-03` | `kb-core-04`, `kb-core-05`, `kb-core-06`, `rag-core-04` | mỏng |
| `ML-CORE` | Machine Learning cổ điển | ML, scikit-learn | [nháp 01](../drafts/ai-engineer-dot-2/01-machine-learning-scikit-learn.md) |  | nháp |
| `DL-CORE` | Deep Learning và framework huấn luyện | Deep Learning, PyTorch, TensorFlow | [nháp 03](../drafts/ai-engineer-dot-2/03-vong-lap-huan-luyen-pytorch.md) | [nháp 04](../drafts/ai-engineer-dot-2/04-so-sanh-framework-ml.md) | nháp |
| `NLP` | Xử lý ngôn ngữ tự nhiên | NLP | [nháp 05](../drafts/ai-engineer-dot-2/05-nlp-co-ban.md) | `llm-core-02` | nháp |
| `TRANSFORMER` | Kiến trúc Transformer | Transformer, attention | [nháp 06](../drafts/ai-engineer-dot-2/06-kien-truc-transformer.md) | `llm-core-02`, `llm-core-03` | nháp |
| `ML-EVAL` | Đánh giá mô hình ML | model evaluation, đánh giá mô hình | [nháp 02](../drafts/ai-engineer-dot-2/02-danh-gia-mo-hinh.md) | `ops-mid-03` | nháp |
| `LLM-APP` | Xây ứng dụng LLM | LLM, Generative AI, GenAI | `llm-mid-03` | `llm-core-02`, `llm-core-07`, `llm-mid-04`, `prod-core-01` | mỏng |
| `PROMPT` | Prompt và context engineering | Prompt Engineering | `llm-core-08` | `llm-core-01`, `llm-core-05`, `llm-mid-01`, `ce-01` | mỏng |
| `EMBEDDING` | Embedding | embedding | `rag-core-02` | `ops-adv-03` | nháp |
| `SEMANTIC-SEARCH` | Tìm kiếm ngữ nghĩa, hybrid, rerank | semantic search, hybrid search, reranking | `rag-mid-01` | `rag-mid-02`, `rag-mid-03`, `rag-core-05` | nháp |
| `VECTOR-DB` | Vector database | vector database, Qdrant, Pinecone, pgvector | `rag-core-03` | `rag-mid-06` | nháp |
| `RAG` | Retrieval-Augmented Generation | RAG | `rag-core-01` | `rag-core-04`, `rag-core-07`, `ops-mid-02` | nháp |
| `AGENT` | AI Agent và tool calling | AI Agents, agentic, tool use, MCP | `rag-adv-02` | `llm-mid-05`, `rag-adv-01`, `rag-adv-07`, `rag-mid-08` | nháp |
| `LLM-FRAMEWORK` | Framework ghép pipeline LLM | LangChain, LangGraph, LlamaIndex | `rag-adv-08` | | mỏng |
| `HUGGING-FACE` | Hệ sinh thái Hugging Face | Hugging Face, transformers, PEFT | | | chưa có |
| `FINETUNE` | Fine-tuning LLM | fine-tuning, LoRA, QLoRA | | `kb-adv-05` | chưa có |
| `QUANTIZATION` | Nén mô hình | quantization, int8, GPTQ, AWQ | | | chưa có |
| `INFERENCE` | Phục vụ và tối ưu inference | vLLM, inference optimization, serving | | `llm-adv-06`, `ops-core-04`, `prod-mid-04` | chưa có |
| `LLMOPS` | Vận hành và đánh giá hệ thống LLM | LLMOps, LLM evaluation, observability | `ops-core-01` | `ops-core-02`, `ops-mid-01`, `ops-mid-04`, `ops-mid-07` | mỏng |
| `MLOPS` | Vận hành mô hình ML | MLOps, model registry, model monitoring | | `ops-core-06`, `ops-adv-07`, `ops-adv-04` | chưa có |
| `AI-SECURITY` | Bảo mật ứng dụng AI | bảo mật, guardrails, data privacy | `llm-adv-02` | `llm-adv-01`, `kb-mid-03`, `kb-adv-03`, `ops-adv-05` | mỏng |
| `AI-SYSTEM-DESIGN` | Thiết kế giải pháp AI production | solution design, hiệu năng, khả năng vận hành | `prod-mid-07` | `prod-core-04`, `prod-mid-02`, `prod-adv-03` | mỏng |

## Cách ghi một JD

1. Tạo file `JD-<năm>-<số thứ tự>.md`, lấy [`JD-2026-001.md`](./JD-2026-001.md) làm mẫu.
2. Mỗi mã chỉ nằm ở **một** nhóm, chọn nhóm mạnh nhất theo thứ tự `required`, `duties`, `plus`:
   - `required`: JD ghi là yêu cầu bắt buộc.
   - `duties`: chỉ xuất hiện trong mô tả công việc.
   - `plus`: chỉ là điểm cộng.
3. Gặp tên mới thì thêm vào cột "Tên thường gặp" của mã đã có. Chỉ tạo mã mới khi không mã nào phù hợp.
4. Repo này public: tóm tắt bằng lời của mình. Không ghi tên công ty, email, số điện thoại, địa chỉ hay nguyên văn JD.

## Đếm tần suất

Chạy ở gốc repo. Đổi `required` thành `duties` hoặc `plus` để đếm nhóm khác.

```bash
grep -h '^required:' docs/jd/JD-*.md | cut -d: -f2 | tr -d '[] ' | tr ',' '\n' | sort | uniq -c | sort -rn
```

Nên có từ 5 JD trở lên mới dùng tần suất để xếp thứ tự viết bài.
