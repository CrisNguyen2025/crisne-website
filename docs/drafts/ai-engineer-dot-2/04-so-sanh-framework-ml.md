---
title: So sánh PyTorch, TensorFlow và scikit-learn
topicSlug: ml-foundations
section: "02. Deep Learning"
status: target
template: comparison
skill: DL-CORE
sources:
  - https://keras.io/keras_3/
  - https://huggingface.co/blog/transformers-v5
  - https://github.com/pytorch/serve
---

## Bối cảnh & Tiêu chí so sánh

JD cho vị trí AI Engineer thường liệt kê PyTorch, TensorFlow và scikit-learn cạnh nhau, dù ba công cụ giải quyết các bài toán khác nhau. scikit-learn dành cho mô hình cổ điển trên dữ liệu bảng. PyTorch và TensorFlow dành cho mạng neural và có autograd, GPU.

Bốn tiêu chí dùng để so sánh:

- Loại bài toán và quy mô dữ liệu.
- Trải nghiệm viết và gỡ lỗi.
- Hệ sinh thái mô hình có sẵn, nhất là LLM.
- Đường đưa mô hình ra production.

## So sánh chi tiết

| Tiêu chí | scikit-learn | PyTorch | TensorFlow / Keras |
|---|---|---|---|
| Bài toán chính | Phân loại, hồi quy, gom cụm trên dữ liệu bảng | Deep learning, LLM, nghiên cứu | Deep learning, nhất là hệ thống đã có sẵn |
| Cách chạy | `fit` / `predict`, chủ yếu trên CPU | Eager mặc định, `torch.compile` để tăng tốc | Eager mặc định, `tf.function` để dựng graph |
| Vòng lặp train | Ẩn trong `fit` | Tự viết hoặc dùng thư viện bọc ngoài | `model.fit` của Keras, tự viết được khi cần |
| Gỡ lỗi | Dễ, ít trạng thái | Như Python thường | Dễ ở eager, khó hơn trong graph |
| Hệ sinh thái LLM | Không có | Hugging Face Transformers, PEFT, vLLM | Hẹp hơn |
| Triển khai | Lưu model cùng phiên bản thư viện | `torch.export`, ONNX, vLLM cho LLM | SavedModel, TensorFlow Serving, LiteRT cho di động |

Ba thay đổi gần đây ảnh hưởng tới lựa chọn:

- **Transformers v5 bỏ hỗ trợ TensorFlow và Flax,** tập trung vào PyTorch. Dự án mới dựa trên mô hình của Hugging Face vì vậy nên bắt đầu bằng PyTorch.
- **Keras 3 chạy trên nhiều backend:** JAX, TensorFlow và PyTorch. Biết Keras không còn đồng nghĩa với khoá chặt vào TensorFlow.
- **TorchServe không còn được bảo trì tích cực.** Repo chính thức thông báo không có kế hoạch vá bảo mật, nên dự án mới cần chọn cách phục vụ khác: vLLM cho LLM, hoặc FastAPI kết hợp ONNX Runtime cho mô hình nhỏ.

Cùng một bài phân loại, scikit-learn cần hai dòng:

```python
clf = LogisticRegression(max_iter=1000).fit(X_train, y_train)
accuracy = clf.score(X_test, y_test)
```

PyTorch cần khai báo mạng, loss, optimizer và vòng lặp. Công sức đó chỉ đáng bỏ ra khi cần kiến trúc riêng, GPU hoặc mô hình pretrained.

## Khi nào chọn phương án nào?

- **Dữ liệu bảng, dưới vài triệu dòng:** scikit-learn, hoặc thư viện gradient boosting như LightGBM và XGBoost.
- **Văn bản, ảnh, âm thanh, fine-tuning LLM:** PyTorch.
- **Dự án đang chạy TensorFlow ổn định:** giữ nguyên. Chi phí viết lại hiếm khi đáng nếu mô hình vẫn đạt yêu cầu.
- **Chạy trên thiết bị di động hoặc vi điều khiển:** so LiteRT với ExecuTorch trên đúng thiết bị đích trước khi quyết định.
- **Có embedding từ API và vài nghìn nhãn:** tính embedding rồi huấn luyện Logistic Regression của scikit-learn. Cách kết hợp này thường là baseline rẻ và khó đánh bại.

> [!WARNING]
> Không nạp file pickle hoặc joblib từ nguồn lạ. Giải tuần tự pickle có thể chạy code tuỳ ý. Với trọng số mô hình, ưu tiên định dạng `safetensors`.

**Học gì trước để đáp ứng JD:** nắm chắc scikit-learn và PyTorch. Với TensorFlow, đọc hiểu được `tf.keras` và chỉ ra được khái niệm tương ứng bên PyTorch là đủ cho phần lớn vị trí thiên về LLM.

### Câu hỏi tự kiểm tra

- Team có mô hình TensorFlow đang chạy tốt và muốn thêm tính năng LLM. Bạn có chuyển toàn bộ sang PyTorch không?
- Vì sao eager execution dễ gỡ lỗi hơn graph?
- Khi nào embedding kết hợp Logistic Regression đủ tốt để không cần fine-tuning?
