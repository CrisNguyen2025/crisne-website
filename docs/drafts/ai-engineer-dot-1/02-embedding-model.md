---
title: Embedding Model
lessonId: rag-core-02
topicSlug: ai-architecture
section: "03. Tầng RAG + Agent Layer · Core"
template: standard
sources:
  - https://arxiv.org/abs/1908.10084
  - https://arxiv.org/abs/2205.13147
---

## Tổng quan & Bài toán

Tìm kiếm theo từ khoá thất bại khi người hỏi và tài liệu dùng từ khác nhau: câu "làm sao để bot không bịa" không chứa chữ nào của bài "Grounding Verification". Embedding model giải quyết vấn đề đó bằng cách biến mỗi đoạn văn bản thành một vector, sao cho hai đoạn gần nghĩa nằm gần nhau trong không gian vector.

Embedding là nền của semantic search, phát hiện trùng lặp, gom cụm, gợi ý bài liên quan và phân loại không cần huấn luyện.

## Cơ chế hoạt động

Embedding model thường là một Transformer encoder. Văn bản đi qua các lớp attention, mỗi token có một vector theo ngữ cảnh, rồi một bước pooling (lấy trung bình hoặc lấy token đặc biệt) gộp lại thành một vector duy nhất cho cả đoạn.

Mô hình học bằng contrastive learning: kéo cặp cùng nghĩa (câu hỏi và đoạn trả lời đúng) lại gần, đẩy cặp khác nghĩa ra xa. Chất lượng phụ thuộc nhiều vào hard negative, tức các đoạn trông giống nhưng sai.

Độ gần thường đo bằng cosine similarity:

```python
def cosine(a, b):
    dot = sum(x * y for x, y in zip(a, b))
    return dot / (norm(a) * norm(b))
```

Khi vector đã chuẩn hoá về độ dài 1, cosine bằng đúng dot product, nên hệ thống lớn thường chuẩn hoá sẵn lúc index để tính nhanh hơn.

**Truy vấn và tài liệu có thể cần hai chế độ khác nhau.** Câu hỏi ngắn và đoạn văn dài có hình dạng khác nhau, nên nhiều model nhận tham số loại tác vụ (query hoặc document). Cùng một chuỗi, hai chế độ cho ra hai vector khác nhau.

**Matryoshka embedding** huấn luyện để phần đầu của vector vẫn dùng được khi cắt ngắn, ví dụ từ 3072 xuống 768 chiều. Cách này giảm 4 lần bộ nhớ với một phần chất lượng bị mất, và vector cắt ngắn cần được chuẩn hoá lại.

## Ví dụ & Áp dụng thực tế

Abot dùng `gemini-embedding-001` với vector 3072 chiều. Ba quyết định trong code phản ánh đặc tính của embedding:

- **Khoá cache gồm tên model và toàn bộ văn bản.** Cache key là SHA-1 của `model + text`. Sửa một chữ trong Lesson hoặc đổi model đều làm vector cũ mất hiệu lực, không có vector lỗi thời nằm lẫn trong index.
- **Cache của truy vấn tách khỏi cache của tài liệu,** vì `embed_query` và `embed_documents` cho hai vector khác nhau trên cùng một chuỗi.
- **Tài liệu quá ngắn chỉ được tìm theo tên.** Một Lesson có dưới 4 từ nội dung sẽ có embedding chủ yếu phản ánh phần khung chung, nên điểm cosine của nó không có ý nghĩa.

Embedding provider cố định là Gemini dù model chat có thể đổi. Đổi embedding model nghĩa là index lại toàn bộ và chỉnh lại mọi ngưỡng, trong khi đổi model chat thì không.

## Lưu ý & Trade-off

> [!WARNING]
> Vector của hai embedding model khác nhau không so sánh được với nhau, kể cả khi cùng số chiều. Khi nâng cấp model, hãy xây index mới song song, đánh giá trên golden set rồi mới chuyển traffic.

**Ngưỡng cosine không dùng chung được.** Giá trị 0.665 của Abot chỉ đúng với một model và một kho dữ liệu. Con số này được chọn bằng cách đo trên bộ câu hỏi có nhãn: nằm giữa điểm cao nhất của câu lạc đề và điểm thấp nhất của câu đúng chủ đề.

**Embedding yếu ở mã định danh và phủ định.** Mã lỗi `E4021`, tên hàm hiếm, số phiên bản, hay cặp "có hỗ trợ" và "không hỗ trợ" thường nằm rất gần nhau. Các trường hợp này cần tìm kiếm từ khoá bổ sung.

**Benchmark công khai chỉ để lọc danh sách rút gọn.** Thứ hạng trên MTEB không đảm bảo kết quả trên tài liệu tiếng Việt chuyên ngành. Quyết định cuối nên dựa vào hit@k và MRR trên câu hỏi thật của hệ thống.

### Câu hỏi tự kiểm tra

- Vì sao đổi embedding model tốn kém hơn đổi model chat?
- Làm thế nào để chọn ngưỡng similarity có căn cứ thay vì đoán 0.7?
- Khi nào nên giảm từ 3072 xuống 768 chiều, và cần đo gì trước khi quyết định?
