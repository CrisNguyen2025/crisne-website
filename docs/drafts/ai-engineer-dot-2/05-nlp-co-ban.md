---
title: NLP từ TF-IDF tới LLM
topicSlug: ml-foundations
section: "03. NLP & Transformer"
status: target
template: standard
skill: NLP
sources:
  - https://arxiv.org/abs/1301.3781
  - https://arxiv.org/abs/1508.07909
  - https://arxiv.org/abs/1810.04805
  - https://arxiv.org/abs/2003.00744
---

## Tổng quan & Bài toán

Máy tính xử lý số, còn ngôn ngữ là chuỗi ký tự nhiều nghĩa và phụ thuộc ngữ cảnh. Natural Language Processing (NLP) giải quyết việc biến văn bản thành biểu diễn số giữ được nghĩa, rồi dùng biểu diễn đó cho từng tác vụ.

Các tác vụ hay gặp trong sản phẩm: phân loại văn bản, trích xuất thực thể (NER), tìm kiếm, tóm tắt, dịch và hỏi đáp. LLM làm được tất cả bằng prompt, nhưng hiểu các tầng bên dưới giúp chọn giải pháp rẻ hơn và tìm ra lỗi do dữ liệu văn bản.

## Cơ chế hoạt động

Biểu diễn văn bản đi qua bốn thế hệ, mỗi thế hệ sửa một giới hạn của thế hệ trước:

| Thế hệ | Ý tưởng | Giới hạn |
|---|---|---|
| Bag of Words, TF-IDF | Đếm từ, từ hiếm nặng hơn | Không biết từ đồng nghĩa, mất thứ tự |
| Word2Vec, GloVe | Mỗi từ một vector học từ ngữ cảnh | Một từ chỉ có một vector, dù nhiều nghĩa |
| BERT và encoder | Vector thay đổi theo câu chứa từ | Cần fine-tune cho từng tác vụ |
| LLM sinh văn bản | Một mô hình làm nhiều tác vụ qua prompt | Đắt, chậm, có thể bịa |

Với Word2Vec, từ "đường" trong "đường phố" và "đường kính trắng" có cùng một vector. Với BERT, hai vector khác nhau vì mô hình đọc cả câu.

**Tokenization** quyết định mô hình nhìn thấy đơn vị nào. Tách theo từ thì gặp từ lạ là bó tay. Tách theo ký tự thì chuỗi quá dài. Byte Pair Encoding (BPE) chọn đường giữa: bắt đầu từ đơn vị nhỏ rồi gộp dần các cặp xuất hiện nhiều nhất. Từ hiếm được ghép từ các mảnh đã biết nên không còn từ nằm ngoài từ điển.

Số token ảnh hưởng thẳng tới chi phí và context. Cùng một nội dung, tiếng Việt thường tốn nhiều token hơn tiếng Anh, vì tokenizer học chủ yếu trên dữ liệu tiếng Anh. Mức chênh tuỳ model, nên cần đếm bằng đúng tokenizer đang dùng.

## Ví dụ & Áp dụng thực tế

Tiếng Việt có bốn vấn đề mà pipeline tiếng Anh không gặp.

**Một chữ có nhiều cách mã hoá.** Chữ có dấu có thể là một ký tự dựng sẵn (NFC) hoặc chữ cái kèm dấu tách rời (NFD). Hai chuỗi trông giống hệt nhau nhưng so sánh ra khác:

```python
import unicodedata

nfc = "tiếng Việt"
nfd = unicodedata.normalize("NFD", nfc)

print(len(nfc), len(nfd), nfc == nfd)               # 10 14 False
print(unicodedata.normalize("NFC", nfd) == nfc)     # True
```

**Hai kiểu đặt dấu thanh:** "xoá" và "xóa" là cùng một từ.

**Viết tắt khi chat:** "dc", "ko", "nma".

**Từ ghép:** "học máy" là một khái niệm gồm hai âm tiết cách nhau bằng dấu cách. Một số mô hình như PhoBERT cần tách từ trước khi đưa vào.

Abot xử lý ba vấn đề đầu bằng một hàm chuẩn hoá chạy trước bước định tuyến. Câu "xoá bài này dc ko" trở thành "xóa bài này được không". Nhờ vậy mọi luật phía sau và cả LLM đọc cùng một cách viết. Danh sách viết tắt cố ý bỏ qua `lm`, `ms`, `ns` vì chúng trùng với thuật ngữ kỹ thuật.

## Lưu ý & Trade-off

**Chuẩn hoá cả hai phía.** Câu hỏi và tài liệu phải qua cùng một bước chuẩn hoá. Chỉ xử lý một phía sẽ làm tìm kiếm từ khoá trượt mà không báo lỗi.

> [!WARNING]
> Đừng xoá dấu, stopword hoặc dấu câu trước khi đưa văn bản vào Transformer. Các bước này có ích cho TF-IDF nhưng làm mất thông tin mà mô hình ngữ cảnh cần. "Không được phép" mất chữ "không" sẽ đảo ngược nghĩa.

**Chọn công cụ theo tác vụ:**

- Định dạng cố định như email, mã đơn hàng: regex.
- Phân loại có vài nghìn nhãn: TF-IDF hoặc embedding kết hợp mô hình tuyến tính.
- NER cho miền hẹp, lưu lượng lớn: fine-tune một encoder nhỏ.
- Tác vụ mới, ít dữ liệu, cần linh hoạt: LLM với structured output.

**Đánh giá theo từng nhóm đầu vào.** Câu không dấu, câu gõ sai và câu trộn Anh-Việt nên có nhãn riêng trong bộ test, vì điểm trung bình dễ che mất các nhóm này.

### Câu hỏi tự kiểm tra

- Người dùng gõ "toan tu" nhưng tài liệu ghi "toán tử". Pipeline của bạn xử lý ở bước nào?
- Vì sao BPE không gặp vấn đề từ nằm ngoài từ điển?
- Khi nào bạn chọn fine-tune encoder nhỏ thay vì gọi LLM cho NER?
