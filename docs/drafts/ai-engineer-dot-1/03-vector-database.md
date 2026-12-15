---
title: Vector Database
lessonId: rag-core-03
topicSlug: ai-architecture
section: "03. Tầng RAG + Agent Layer · Core"
template: standard
sources:
  - https://arxiv.org/abs/1603.09320
  - https://github.com/pgvector/pgvector
---

## Tổng quan & Bài toán

Sau khi có embedding, hệ thống cần tìm k vector gần nhất với vector câu hỏi. Cách đơn giản là so với tất cả (exact search), chi phí tăng tuyến tính theo số vector. Một triệu vector 3072 chiều kiểu float32 chiếm khoảng 12,3 GB và mỗi truy vấn phải quét hết.

Vector database giải quyết bài toán này bằng chỉ mục Approximate Nearest Neighbor (ANN): chấp nhận bỏ sót một phần nhỏ kết quả để trả lời nhanh hơn nhiều. Đi kèm là các khả năng của một database: lọc theo metadata, cập nhật, xoá, sao lưu và phân quyền.

## Cơ chế hoạt động

Hai họ chỉ mục phổ biến:

| | HNSW | IVF |
|---|---|---|
| Ý tưởng | Đồ thị nhiều tầng, đi từ tầng thưa xuống tầng dày | Chia vector thành cụm, chỉ quét vài cụm gần nhất |
| Tham số chính | `M`, `ef_construction`, `ef_search` | `lists`, `probes` |
| Điểm mạnh | Recall cao, độ trễ thấp, thêm dữ liệu dần được | Xây nhanh, tốn ít bộ nhớ hơn |
| Điểm yếu | Tốn RAM, xây chậm | Cần dữ liệu để phân cụm, recall giảm khi phân bố dữ liệu thay đổi |

`ef_search` và `probes` là hai núm chỉnh lúc truy vấn: tăng lên thì recall tăng và độ trễ tăng theo.

**Quantization** giảm bộ nhớ bằng cách lưu vector ở độ chính xác thấp hơn. Chuyển float32 sang int8 giảm 4 lần. Cách dùng thường gặp là tìm ứng viên trên vector đã nén rồi chấm lại bằng vector gốc.

**Lọc metadata** có hai kiểu. Lọc sau (post-filter) lấy top-k rồi mới bỏ kết quả sai điều kiện, nên có thể trả về ít hơn k. Lọc trước (pre-filter) chỉ tìm trong tập hợp lệ, đúng số lượng hơn nhưng cần chỉ mục hỗ trợ.

## Ví dụ & Áp dụng thực tế

Abot **không dùng** vector database. Kho hiện có hơn 100 Lesson, nên Abot giữ toàn bộ vector trong RAM và tính cosine với từng vector. Quyết định này được ghi thành ADR kèm điều kiện xem lại:

- Khi index đầy đủ mất hơn 5 phút (ước tính khoảng 500 Lesson với quota miễn phí), bước đầu tiên là lưu cache embedding bền vững.
- Chỉ cân nhắc vector database khi đã có cache mà tìm kiếm vẫn chậm.

Với hệ thống đã chạy PostgreSQL, `pgvector` là bước tiếp theo ít tốn kém nhất vì vector nằm cùng giao dịch với dữ liệu nghiệp vụ:

```sql
CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops);

SET hnsw.ef_search = 100;
SELECT id, 1 - (embedding <=> $1) AS similarity
FROM chunks
WHERE tenant_id = $2
ORDER BY embedding <=> $1
LIMIT 10;
```

Chỉ mục của kiểu `vector` trong pgvector giới hạn 2.000 chiều. Embedding 3072 chiều cần kiểu `halfvec` hoặc cắt ngắn bằng Matryoshka.

## Lưu ý & Trade-off

**Chọn theo quy mô và hạ tầng đang có:**

- Vài nghìn vector: quét toàn bộ trong bộ nhớ, recall 100%, không thêm hạ tầng.
- Đã có PostgreSQL, tới vài triệu vector: `pgvector`.
- Cần lọc phức tạp, nhiều tenant hoặc mở rộng ngang: engine chuyên dụng như Qdrant, Milvus, Weaviate hoặc dịch vụ quản lý như Pinecone.

> [!INFO]
> Recall của ANN và chất lượng retrieval là hai phép đo khác nhau. Recall của ANN so với exact search trên cùng embedding. ANN đạt 99% recall vẫn trả kết quả sai nếu embedding kém.

**Giá của việc giữ vector trong RAM:** mỗi instance phải nạp toàn bộ vector khi khởi động, nên kho càng lớn thì cold start càng chậm.

**Xoá dữ liệu cần kế hoạch.** Khi tài liệu gốc bị xoá hoặc đổi quyền, vector tương ứng phải được cập nhật theo. Vector sót lại là một đường rò rỉ dữ liệu.

### Câu hỏi tự kiểm tra

- Hệ thống có 5.000 chunk. Bạn có đề xuất vector database không, và dựa vào số đo nào?
- Truy vấn lọc theo `tenant_id` chỉ trả về 2 kết quả dù `LIMIT 10`. Nguyên nhân có thể là gì?
- Tăng `ef_search` ảnh hưởng thế nào tới recall, độ trễ và bộ nhớ?
