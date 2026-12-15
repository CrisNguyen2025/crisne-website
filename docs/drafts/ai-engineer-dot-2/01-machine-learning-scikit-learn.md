---
title: Machine Learning cổ điển với scikit-learn
topicSlug: ml-foundations
section: "01. Machine Learning"
status: target
template: standard
skill: ML-CORE
sources:
  - https://scikit-learn.org/stable/common_pitfalls.html
---

## Tổng quan & Bài toán

Machine Learning học một hàm từ dữ liệu thay vì để lập trình viên viết từng luật. Với bài toán có giám sát, mỗi mẫu gồm đặc trưng `X` và nhãn `y`. Mô hình tìm quan hệ giữa hai phần đó rồi áp dụng lên mẫu chưa gặp.

Mục tiêu là khả năng tổng quát hoá: đúng trên dữ liệu mới. Một mô hình thuộc lòng tập huấn luyện vẫn có thể vô dụng khi triển khai.

Dù LLM xử lý được nhiều việc, mô hình cổ điển vẫn hợp với dữ liệu bảng, bài toán cần độ trễ vài mili giây, chi phí gần bằng không và kết quả giải thích được.

## Cơ chế hoạt động

**Chọn mô hình theo dạng dữ liệu:**

| Mô hình | Hợp với | Điểm yếu |
|---|---|---|
| Logistic / Linear Regression | Baseline, cần giải thích | Chỉ học quan hệ tuyến tính |
| Random Forest | Dữ liệu bảng, ít tinh chỉnh | Mô hình lớn, khó ngoại suy |
| Gradient Boosting | Dữ liệu bảng, cần độ chính xác cao | Nhạy với tham số |
| k-Nearest Neighbors | Dữ liệu ít, ranh giới phức tạp | Chậm khi dữ liệu lớn |
| K-Means | Gom cụm khi không có nhãn | Phải chọn số cụm trước |

**Bias và variance.** Mô hình quá đơn giản sai trên cả tập train lẫn tập validation (underfitting). Mô hình quá phức tạp đúng trên train nhưng sai trên validation (overfitting). Cách giảm overfitting: thêm dữ liệu, regularization, giảm độ phức tạp, dừng sớm.

**Chia dữ liệu thành ba phần có vai trò riêng:**

- **Train:** học tham số.
- **Validation:** chọn mô hình, siêu tham số và ngưỡng. Dữ liệu ít thì dùng cross-validation.
- **Test:** đo một lần ở cuối. Mỗi lần nhìn kết quả test rồi sửa mô hình là một lần làm tập test mất giá trị.

**Data leakage** xảy ra khi thông tin không có lúc dự đoán lọt vào lúc huấn luyện. Ví dụ phổ biến là chuẩn hoá trên toàn bộ dữ liệu trước khi chia tập. `Pipeline` của scikit-learn chặn lỗi này vì bước tiền xử lý chỉ `fit` trên phần train của từng fold:

```python
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.pipeline import make_pipeline

model = make_pipeline(
    TfidfVectorizer(ngram_range=(1, 2), min_df=2),
    LogisticRegression(max_iter=1000, class_weight="balanced"),
)
cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
scores = cross_val_score(model, texts, labels, cv=cv, scoring="f1_macro")
print(scores.mean(), scores.std())
```

Độ lệch chuẩn giữa các fold quan trọng ngang giá trị trung bình. Hai mô hình chênh 0.01 trong khi độ lệch là 0.03 thì chưa thể kết luận bên nào tốt hơn.

## Ví dụ & Áp dụng thực tế

Abot cần biết một câu hỏi thuộc lộ trình học, thuộc lĩnh vực nhưng chưa có bài, hay nằm ngoài phạm vi. Đây là bài toán phân loại ba lớp, được giải bằng một đặc trưng duy nhất: cosine của câu hỏi với tài liệu gần nhất, so với hai ngưỡng.

- Từ 0.7123 trở lên: đã có bài trong lộ trình.
- Dưới 0.7123 nhưng trên vùng quanh 0.6259: thuộc lĩnh vực, chưa có bài.
- Trong khoảng 0.6259 cộng trừ 0.008: không chắc, chuyển cho LLM quyết định.
- Thấp hơn nữa: ngoài phạm vi.

Cách làm này áp dụng đúng kỷ luật của ML. Ngưỡng được chọn trên 32 câu thuộc tập `split-tune`, còn tập `split-holdout` dùng chủ đề khác và chỉ để đo. Việc chọn ngưỡng còn tính đến chi phí: khi các lớp chồng lên nhau, ngưỡng được đặt để không nhận nhầm câu ngoài phạm vi, vì đó là lỗi tốn kém hơn.

## Lưu ý & Trade-off

> [!WARNING]
> Dữ liệu theo thời gian không được chia ngẫu nhiên. Huấn luyện trên tháng 6 rồi kiểm tra trên tháng 5 là dùng tương lai để đoán quá khứ. Hãy dùng `TimeSeriesSplit` hoặc cắt theo mốc thời gian.

**Chia theo nhóm khi các mẫu liên quan nhau.** Nhiều câu hỏi của cùng một người dùng nằm ở cả train và test sẽ làm điểm cao giả. `GroupKFold` giữ mỗi người ở một phía.

**Bắt đầu bằng baseline đơn giản.** Logistic Regression hoặc luật "luôn đoán lớp phổ biến nhất" cho biết mô hình phức tạp có đáng chi phí hay không.

**Chọn giữa ML cổ điển và LLM:** có vài nghìn nhãn, lớp cố định và lưu lượng lớn thì mô hình nhỏ rẻ và ổn định hơn. Chưa có nhãn hoặc danh sách lớp hay đổi thì bắt đầu bằng LLM, rồi dùng kết quả đã kiểm duyệt làm nhãn cho mô hình nhỏ.

### Câu hỏi tự kiểm tra

- Accuracy trên train là 99%, trên validation là 71%. Bạn thử những gì, theo thứ tự nào?
- Vì sao gọi `fit_transform` trên toàn bộ dữ liệu trước khi chia tập là sai?
- Khi nào bạn chọn Logistic Regression thay vì gọi LLM để phân loại ticket?
