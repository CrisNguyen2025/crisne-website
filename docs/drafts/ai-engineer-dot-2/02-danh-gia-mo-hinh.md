---
title: Đánh giá mô hình Machine Learning
topicSlug: ml-foundations
section: "01. Machine Learning"
status: target
template: standard
skill: ML-EVAL
sources:
  - https://scikit-learn.org/stable/modules/model_evaluation.html
---

## Tổng quan & Bài toán

Chọn sai thước đo dẫn tới chọn sai mô hình. Một bộ lọc gian lận luôn trả lời "không gian lận" đạt accuracy 99% khi chỉ 1% giao dịch là gian lận, và không bắt được vụ nào.

Đánh giá mô hình trả lời ba câu hỏi: mô hình sai ở đâu, loại sai nào đắt hơn, và điểm số đo được có đáng tin không.

## Cơ chế hoạt động

Với phân loại nhị phân, mọi chỉ số đều tính từ bốn ô của confusion matrix. Ví dụ 1.000 email có 50 email spam, và bộ lọc đánh dấu 100 email:

| | Đoán spam | Đoán không spam |
|---|---|---|
| Thật sự spam | 40 (TP) | 10 (FN) |
| Không phải spam | 60 (FP) | 890 (TN) |

- **Accuracy** = (40 + 890) / 1000 = 0.93. Mô hình luôn đoán "không spam" đạt 0.95, tức là cao hơn.
- **Precision** = 40 / 100 = 0.40. Trong số email bị đánh dấu, 40% đúng là spam.
- **Recall** = 40 / 50 = 0.80. Trong số spam thật, 80% bị bắt.
- **F1** = 2 × 0.40 × 0.80 / (0.40 + 0.80) = 0.53. Trung bình điều hoà nên bị kéo về phía chỉ số thấp hơn.

```python
def scores(tp, fp, fn):
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    total = precision + recall
    f1 = 2 * precision * recall / total if total else 0.0
    return precision, recall, f1
```

**Ngưỡng quyết định** đổi precision lấy recall. Hạ ngưỡng thì bắt được nhiều hơn và báo nhầm nhiều hơn. ROC-AUC và PR-AUC tổng hợp chất lượng trên mọi ngưỡng.

Khi lớp dương hiếm, PR-AUC cho thông tin hữu ích hơn ROC-AUC. Trong bảng trên, tỷ lệ báo nhầm là 60/950, chỉ 6.3% và trông rất tốt, trong khi precision chỉ 0.40.

**Nhiều lớp:** macro-F1 tính trung bình đều giữa các lớp nên lớp hiếm có tiếng nói ngang lớp phổ biến. Micro-F1 gộp mọi mẫu nên nghiêng về lớp phổ biến.

**Hồi quy:** MAE dễ hiểu và ít nhạy với điểm ngoại lai. RMSE phạt nặng sai số lớn.

**Xếp hạng:** hit@k, MRR và nDCG đo vị trí của kết quả đúng, dùng cho tìm kiếm và RAG.

## Ví dụ & Áp dụng thực tế

Abot định tuyến tin nhắn và từng cho phép ghi dữ liệu qua chat. Bộ đánh giá của router không gom mọi thứ vào một con số accuracy, mà đếm riêng từng loại lỗi:

- `wrong_write`: ghi dữ liệu khi người dùng không yêu cầu. Lỗi nguy hiểm nhất.
- `dropped`: bỏ qua một yêu cầu ghi hợp lệ.
- `misroute`: chuyển câu hỏi tới sai nhánh xử lý.

Baseline hoạt động như bánh cóc: số lỗi trên tập stress không được tăng và số câu đúng trên tập held-out không được giảm. Mỗi quyết định bị đổi được in ra để người duyệt đọc trước khi chấp nhận baseline mới.

Kết quả còn được chia theo nhóm câu hỏi: đúng tên khái niệm, diễn đạt lại, không dấu, sai chính tả, ngoài phạm vi. Nhờ đó một điểm trung bình cao không che được nhóm đang kém.

## Lưu ý & Trade-off

**Chọn chỉ số từ chi phí của lỗi.** Sàng lọc bệnh ưu tiên recall vì bỏ sót nguy hiểm. Tự động khoá tài khoản ưu tiên precision vì khoá nhầm gây hại cho người dùng thật.

> [!WARNING]
> Tập test nhỏ cho điểm số dao động mạnh. Accuracy 90% trên 50 mẫu có khoảng tin cậy 95% rộng xấp xỉ từ 79% đến 96%. Hãy báo kèm cỡ mẫu và khoảng tin cậy.

**Điểm offline và kết quả thật có thể lệch nhau.** Dữ liệu thay đổi sau khi triển khai, nên cần theo dõi phân bố đầu vào, lấy mẫu gán nhãn định kỳ và chạy A/B test cho thay đổi lớn.

**Xác suất đầu ra chưa chắc đã đúng nghĩa xác suất.** Nếu hệ thống dùng giá trị 0.8 để ra quyết định, hãy kiểm tra calibration: trong các mẫu được chấm 0.8, khoảng 80% có thật sự đúng không.

### Câu hỏi tự kiểm tra

- Mô hình A có precision 0.9, recall 0.5. Mô hình B có precision 0.6, recall 0.9. Chọn mô hình nào cho phát hiện gian lận có người duyệt lại?
- Vì sao ROC-AUC cao vẫn có thể đi kèm precision thấp?
- Điểm F1 tăng từ 0.81 lên 0.82 trên 200 mẫu. Bạn có triển khai không?
