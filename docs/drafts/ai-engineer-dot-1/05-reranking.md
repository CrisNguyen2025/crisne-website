---
title: Reranking (Cross-Encoder)
lessonId: rag-mid-03
topicSlug: ai-architecture
section: "03. Tầng RAG + Agent Layer · Trung cấp"
template: standard
sources:
  - https://arxiv.org/abs/1901.04085
---

## Tổng quan & Bài toán

Bước truy xuất đầu tiên phải quét cả kho nên cần nhanh, và cái giá là xếp hạng thô. Câu hỏi "embedding là gì" có thể đưa bài "Embedding Drift" lên trên bài "Embedding Model", vì cả hai đều chứa từ khoá và nằm gần nhau về nghĩa.

Reranking thêm một bước chấm lại trên tập ứng viên nhỏ bằng mô hình đọc kỹ hơn. Bước truy xuất lo việc không bỏ sót (recall), bước rerank lo việc xếp đúng thứ tự (precision).

## Cơ chế hoạt động

**Bi-encoder** (embedding model) mã hoá câu hỏi và tài liệu riêng rẽ rồi so hai vector. Vector tài liệu tính sẵn được nên tìm kiếm nhanh, nhưng mô hình không bao giờ thấy câu hỏi và tài liệu cùng lúc.

**Cross-encoder** nhận cả cặp `[câu hỏi, tài liệu]` trong một lượt chạy, nên attention nối trực tiếp từng từ của câu hỏi với từng từ của tài liệu. Kết quả chính xác hơn, nhưng không tính sẵn được: 50 ứng viên cần 50 lượt chấm cho mỗi câu hỏi.

| Cách rerank | Ưu điểm | Nhược điểm |
|---|---|---|
| Cross-encoder tự host | Độ trễ ổn định, không gửi dữ liệu ra ngoài | Cần hạ tầng chạy model, thường là GPU |
| API rerank | Tích hợp nhanh | Tính phí theo lượt, dữ liệu đi ra ngoài |
| LLM xếp hạng danh sách | Không cần thêm model, hiểu chỉ dẫn bằng lời | Chậm hơn, có thể trả định dạng hỏng |

Quy trình thường dùng: lấy 20 đến 100 ứng viên, rerank, giữ 3 đến 8 tài liệu cho prompt.

## Ví dụ & Áp dụng thực tế

Abot dùng LLM để xếp hạng: gửi tối đa 8 ứng viên, mỗi ứng viên 300 ký tự, và yêu cầu trả về một mảng JSON các `id`. Phần đáng học nằm ở cách xử lý khi có lỗi (code rút gọn):

```python
def parse_order(text, ids):
    named = extract_json_list(text)          # [] nếu không đọc được
    ordered = [i for i in dict.fromkeys(named) if i in set(ids)]
    return ordered + [i for i in ids if i not in ordered]
```

Ba bảo đảm suy ra từ đoạn code này: `id` do mô hình bịa bị loại, tài liệu mô hình quên vẫn được giữ ở cuối, và câu trả lời hỏng thì trả về đúng thứ tự ban đầu. Cộng thêm timeout 8 giây, một lần rerank lỗi chỉ đưa hệ thống về kết quả của hybrid search.

**Rerank có điều kiện.** Abot chỉ gọi reranker khi hai tài liệu đứng đầu có cosine chênh nhau dưới 0.0295, tức là khi bước truy xuất đang phân vân. Trên tập tinh chỉnh, điều kiện này kích hoạt ở 23,5% câu hỏi và bắt được 2 trong 3 câu bị xếp sai. Tập này chỉ có 32 câu, nên con số đủ để chọn giá trị khởi đầu và chưa đủ để kết luận về hiệu quả.

Reranking của Abot đang **tắt mặc định**. Hybrid search đã đạt MRR@5 0.932 trên bộ đánh giá được ghi lại, nên phần cải thiện còn lại nhỏ so với một lời gọi LLM thêm vào mỗi câu hỏi.

## Lưu ý & Trade-off

> [!WARNING]
> Reranker chỉ sắp xếp lại những gì đã tìm được. Nếu tài liệu đúng không nằm trong tập ứng viên, reranker không cứu được. Hãy đo recall@50 của bước truy xuất trước khi đầu tư vào rerank.

**Đo trước khi thêm.** So MRR và nDCG của hai cấu hình có và không có rerank trên cùng golden set, kèm p95 latency và chi phí mỗi câu hỏi. MRR tăng 0.01 đổi lấy thêm một giây chờ thường không đáng.

**Cắt ngắn ứng viên có thể giấu đáp án.** Chỉ đưa 300 ký tự đầu thì nhanh và rẻ, nhưng đoạn chứa đáp án có thể nằm phía sau. Rerank theo chunk đã khớp an toàn hơn rerank theo phần đầu tài liệu.

**Điểm rerank giúp từ chối trả lời.** Cross-encoder cho điểm liên quan theo từng cặp, nên có thể đặt ngưỡng "không có tài liệu phù hợp" trên điểm này. Cách xếp hạng bằng LLM chỉ trả thứ tự, không có điểm để đặt ngưỡng.

### Câu hỏi tự kiểm tra

- Vì sao không dùng cross-encoder để tìm trực tiếp trên toàn bộ kho?
- Recall@50 là 0.70 và MRR là 0.65. Bạn ưu tiên cải thiện bước nào?
- Reranker timeout giữa lúc có người dùng đang chờ. Hệ thống nên làm gì?
