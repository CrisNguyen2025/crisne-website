---
title: Retrieval-Augmented Generation (RAG)
lessonId: rag-core-01
topicSlug: ai-architecture
section: "03. Tầng RAG + Agent Layer · Core"
template: standard
sources:
  - https://arxiv.org/abs/2005.11401
  - https://arxiv.org/abs/2307.03172
---

## Tổng quan & Bài toán

LLM chỉ biết những gì có trong dữ liệu huấn luyện. Tài liệu nội bộ, dữ liệu mới và dữ liệu riêng của từng người dùng đều nằm ngoài tầm với của mô hình, nên khi bị hỏi, mô hình dễ bịa. Retrieval-Augmented Generation (RAG) giải quyết việc này bằng cách tìm các đoạn tài liệu liên quan rồi đặt vào prompt, để mô hình trả lời dựa trên đoạn văn bản cụ thể.

RAG mang lại ba lợi ích đo được: cập nhật kiến thức bằng cách index lại tài liệu, trích dẫn được nguồn cho từng khẳng định, và lọc tài liệu theo quyền của người hỏi trước khi mô hình nhìn thấy.

## Cơ chế hoạt động

Hệ thống RAG có hai luồng chạy ở hai thời điểm khác nhau.

**Luồng index (offline):** đọc tài liệu, làm sạch, cắt thành chunk, tính embedding cho từng chunk, rồi lưu vector cùng metadata (nguồn, quyền truy cập, anchor).

**Luồng truy vấn (online):**

1. Chuẩn hoá câu hỏi. Câu "bài đó dùng khi nào" phải được viết lại thành câu đầy đủ trước khi tìm.
2. Truy xuất ứng viên bằng vector, từ khoá, hoặc cả hai.
3. Lọc và xếp hạng lại, chỉ giữ vài đoạn tốt nhất.
4. Dựng prompt gồm chỉ dẫn, tài liệu và câu hỏi, mỗi tài liệu có `id` riêng.
5. Sinh câu trả lời kèm trích dẫn `id`.
6. Kiểm tra đầu ra: trích dẫn có tồn tại không, có lộ dữ liệu cá nhân không.

## Ví dụ & Áp dụng thực tế

Abot, trợ lý hỏi đáp trên kho Lesson của CGent, đi theo đúng luồng trên:

| Bước | Cách Abot làm |
|---|---|
| Chunking | Cắt theo heading `h2`/`h3`, tối đa 900 ký tự mỗi chunk, giữ anchor để link thẳng tới mục |
| Truy xuất | BM25 (SQLite FTS5) và cosine trên vector Gemini, gộp bằng Reciprocal Rank Fusion |
| Lọc | Bỏ tài liệu có cosine dưới 0.665, sau đó bỏ tài liệu có điểm dưới 45% điểm cao nhất |
| Dựng prompt | Bọc mỗi tài liệu trong thẻ `<document id="...">`, xếp tài liệu mạnh ở hai đầu context |
| Hậu kiểm | Xoá link tới nguồn lạ, che dữ liệu cá nhân ngay khi đang stream |

Việc xếp tài liệu mạnh ở hai đầu dựa trên hiện tượng lost-in-the-middle: nhiều mô hình dùng thông tin ở giữa context kém hơn thông tin ở đầu và cuối.

Khi không có tài liệu nào vượt ngưỡng 0.665, bước truy xuất trả về rỗng. Nhờ vậy Abot có thể nói "chưa có bài về chủ đề này" thay vì ghép câu trả lời từ tài liệu gần nhất nhưng sai chủ đề.

## Lưu ý & Trade-off

**Chẩn đoán lỗi theo từng tầng.** Một câu trả lời sai có hai nguyên nhân chính. Nếu đoạn chứa đáp án không có trong context, lỗi nằm ở retrieval: xem lại chunking, embedding, ngưỡng lọc. Nếu đoạn đó có trong context mà câu trả lời vẫn sai, lỗi nằm ở generation: xem lại prompt, số lượng tài liệu nhiễu, model. Đo riêng hai tầng giúp tránh sửa prompt cho một lỗi retrieval.

**Chọn RAG, long context hay fine-tuning.** RAG hợp với kiến thức thay đổi thường xuyên và cần trích dẫn. Đưa cả tài liệu vào context hợp khi tài liệu ngắn, ít và cần đọc trọn vẹn. Fine-tuning hợp để dạy định dạng, giọng văn hoặc kỹ năng lặp lại, và khó dùng để cập nhật từng dữ kiện.

> [!WARNING]
> Tài liệu truy xuất là dữ liệu không tin cậy. Một đoạn văn bản có thể chứa câu lệnh nhắm vào mô hình (indirect prompt injection). Cần escape nội dung, tách rõ dữ liệu với chỉ dẫn, và không cấp quyền ghi cho luồng đọc tài liệu ngoài.

### Câu hỏi tự kiểm tra

- Người dùng báo chatbot trả lời sai. Bạn kiểm tra gì trước để biết lỗi do retrieval hay generation?
- Vì sao tăng top-k từ 5 lên 20 có thể làm câu trả lời kém đi?
- Hệ thống nhiều tenant cần lọc quyền ở bước nào, và vì sao lọc sau khi sinh câu trả lời là quá muộn?
