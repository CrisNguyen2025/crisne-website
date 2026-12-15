---
title: Hybrid Search
lessonId: rag-mid-01
topicSlug: ai-architecture
section: "03. Tầng RAG + Agent Layer · Trung cấp"
template: standard
sources:
  - https://arxiv.org/abs/2104.08663
---

## Tổng quan & Bài toán

Tìm kiếm từ khoá và tìm kiếm vector sai ở những chỗ khác nhau. BM25 tìm chính xác mã lỗi, tên hàm, tên riêng, nhưng bỏ sót câu diễn đạt khác từ. Vector tìm được câu đồng nghĩa, nhưng dễ trượt với mã định danh và từ hiếm. Hybrid search chạy cả hai rồi gộp kết quả, để phương pháp này bù cho phương pháp kia.

## Cơ chế hoạt động

**BM25** chấm điểm tài liệu theo từ khoá dựa trên ba yếu tố: từ càng hiếm trong kho thì càng nặng, từ lặp lại nhiều lần thì điểm tăng chậm dần, và tài liệu dài bị giảm điểm.

**Vấn đề khi gộp:** điểm BM25 không có trần, còn cosine nằm trong khoảng hẹp. Cộng trực tiếp hai điểm khiến một bên lấn át bên kia. Có hai cách xử lý:

- **Chuẩn hoá rồi cộng có trọng số:** `alpha * vector + (1 - alpha) * bm25`. Linh hoạt, nhưng phải chỉnh `alpha` và nhạy với điểm ngoại lai.
- **Reciprocal Rank Fusion (RRF):** bỏ qua điểm số, chỉ dùng thứ hạng. Mỗi danh sách đóng góp `1 / (k + rank)` cho tài liệu, với `k` thường là 60.

Ví dụ với RRF, `k = 60`:

| Tài liệu | Hạng BM25 | Hạng vector | Điểm RRF |
|---|---|---|---|
| A | 1 | 5 | 1/61 + 1/65 = 0.0318 |
| B | 2 | 2 | 1/62 + 1/62 = 0.0323 |

B thắng vì cả hai phương pháp cùng xếp B khá cao. RRF ưu tiên sự đồng thuận hơn một thứ hạng nhất đơn lẻ.

## Ví dụ & Áp dụng thực tế

Abot dùng SQLite FTS5 cho BM25, vector Gemini cho ngữ nghĩa và RRF với `k = 60`. Phần gộp chỉ cần vài dòng:

```python
scores = {}
for results in (fts_results, vector_results):
    for rank, doc in enumerate(results, start=1):
        scores[doc.id] = scores.get(doc.id, 0.0) + 1.0 / (60 + rank)
```

`evals/README.md` của Abot ghi lại một lần so sánh trên 83 câu hỏi, gồm 65 câu đúng chủ đề và 18 câu lạc đề:

| Chỉ số | Chỉ BM25 | Hybrid |
|---|---|---|
| hit@5 | 0.954 | 1.000 |
| MRR@5 | 0.840 | 0.932 |
| Tỷ lệ từ chối câu lạc đề | 0.111 | 0.667 |

Mức tăng lớn nhất nằm ở câu lạc đề. BM25 gần như luôn tìm được tài liệu trùng vài chữ, còn hybrid của Abot loại tài liệu có cosine dưới 0.665. Ba câu BM25 trượt gồm câu gõ không dấu, câu gõ sai chính tả và câu cần nhiều tài liệu; hybrid tìm đúng cả ba.

Abot còn giữ một đường lui: khi API embedding lỗi hoặc hết quota, tìm kiếm chạy bằng BM25 và gắn cờ `embedding_degraded` vào trace để lọc ra các lượt bị ảnh hưởng.

## Lưu ý & Trade-off

**RRF làm mất thông tin về độ chắc chắn.** Điểm RRF cao nhất với hai danh sách chỉ khoảng 0.033, dù tài liệu rất liên quan hay chỉ tạm được. Vì vậy ngưỡng "có liên quan không" phải đặt trên cosine hoặc điểm reranker, trước khi gộp.

> [!WARNING]
> Tiếng Việt cần xử lý riêng ở nhánh BM25: chuẩn hoá Unicode NFC, danh sách stopword, và phương án cho câu gõ không dấu. Tokenizer tách theo khoảng trắng sẽ cắt "học máy" thành hai từ rời.

**Chi phí:** hybrid phải duy trì hai chỉ mục đồng bộ với nhau. Hai chỉ mục lệch phiên bản sẽ sinh lỗi khó tìm, nên việc thay chỉ mục cần diễn ra cùng lúc.

**Khi nào chưa cần hybrid:** kho nhỏ toàn văn bản mô tả, người dùng hỏi bằng ngôn ngữ tự nhiên và golden set cho thấy vector đã đủ. Khi dữ liệu có mã sản phẩm, log, tên API thì nên có nhánh từ khoá từ đầu.

### Câu hỏi tự kiểm tra

- Vì sao không cộng thẳng điểm BM25 với cosine?
- Trong bảng ví dụ, nếu bỏ nhánh vector thì A hay B đứng đầu, và điều đó nói gì về RRF?
- Làm sao để hệ thống hybrid trả lời "không có tài liệu phù hợp" thay vì luôn trả về top 5?
