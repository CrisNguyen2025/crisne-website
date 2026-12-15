---
title: Vòng lặp huấn luyện với PyTorch
topicSlug: ml-foundations
section: "02. Deep Learning"
status: target
template: implementation
skill: DL-CORE
sources:
  - https://docs.pytorch.org/tutorials/beginner/basics/optimization_tutorial.html
  - https://arxiv.org/abs/1412.6980
---

## Mục tiêu & Yêu cầu

Mạng neural là một chuỗi phép nhân ma trận xen kẽ hàm kích hoạt phi tuyến. Huấn luyện là quá trình chỉnh hàng triệu trọng số để loss giảm dần. Nắm được vòng lặp huấn luyện giúp đọc hiểu code fine-tuning và gỡ lỗi khi loss không giảm.

Một bước huấn luyện gồm bốn việc:

1. **Forward:** đưa batch qua mạng để có dự đoán.
2. **Loss:** đo khoảng cách giữa dự đoán và nhãn.
3. **Backward:** autograd dùng chain rule tính gradient của loss theo từng trọng số.
4. **Update:** optimizer dịch trọng số ngược hướng gradient một đoạn tỷ lệ với learning rate.

Yêu cầu trước khi bắt đầu: hiểu tensor, đạo hàm riêng ở mức trực giác, và có PyTorch trong môi trường.

## Các bước triển khai

**Bước 1: Dựng mô hình và chọn loss.** `CrossEntropyLoss` nhận logits thô, nên lớp cuối không thêm softmax.

```python
import torch
from torch import nn

device = "cuda" if torch.cuda.is_available() else "cpu"
model = nn.Sequential(
    nn.Linear(768, 256), nn.ReLU(), nn.Dropout(0.1), nn.Linear(256, 10)
).to(device)
loss_fn = nn.CrossEntropyLoss()
optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=0.01)
```

**Bước 2: Viết vòng lặp train.**

```python
for epoch in range(num_epochs):
    model.train()
    for x, y in train_loader:
        x, y = x.to(device), y.to(device)
        optimizer.zero_grad()
        loss = loss_fn(model(x), y)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
```

PyTorch cộng dồn gradient qua các lần `backward()`, nên thiếu `zero_grad()` làm gradient của batch cũ lẫn vào batch mới.

**Bước 3: Đánh giá đúng chế độ.**

```python
    model.eval()
    correct = total = 0
    with torch.no_grad():
        for x, y in val_loader:
            x, y = x.to(device), y.to(device)
            correct += (model(x).argmax(dim=1) == y).sum().item()
            total += y.numel()
    print(epoch, correct / total)
```

`model.eval()` tắt dropout và chuyển batch norm sang dùng thống kê đã lưu. `torch.no_grad()` bỏ việc ghi đồ thị tính toán để tiết kiệm bộ nhớ. Hai lệnh làm hai việc khác nhau và cần cả hai.

**Bước 4: Lưu checkpoint tốt nhất theo validation.** Lưu `state_dict` của cả model lẫn optimizer để có thể chạy tiếp, kèm cấu hình và phiên bản dữ liệu.

**Bước 5: Tối ưu khi mô hình lớn.** Mixed precision giảm bộ nhớ. Gradient accumulation cộng gradient của nhiều batch nhỏ trước khi gọi `step()`, để mô phỏng batch lớn trên GPU ít bộ nhớ. Learning rate thường cần warmup rồi giảm dần.

## Kiểm thử & Lỗi thường gặp

**Hai phép thử nên chạy trước khi huấn luyện thật:**

- **Loss ban đầu phải khớp lý thuyết.** Với 10 lớp cân bằng và mô hình chưa học gì, cross-entropy xấp xỉ `ln(10) ≈ 2.303`. Lệch xa con số này thường là dấu hiệu khởi tạo hoặc nhãn có vấn đề.
- **Mô hình phải học thuộc được một batch.** Lặp trên đúng một batch nhỏ mà loss không về gần 0 thì pipeline có lỗi.

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Loss thành `NaN` | Learning rate quá cao, chia cho 0 | Giảm learning rate, clip gradient, kiểm tra dữ liệu |
| Loss không giảm | Thiếu `zero_grad`, nhãn lệch, learning rate quá thấp | Thử học thuộc một batch |
| Train tốt, validation kém | Overfitting | Thêm dữ liệu, dropout, weight decay, dừng sớm |
| Kết quả validation dao động | Quên `model.eval()` | Gọi `eval()` trước khi đo |
| Hết bộ nhớ GPU | Batch lớn, giữ tensor `loss` trong list | Giảm batch, lưu `loss.item()` |

> [!INFO]
> Với ứng dụng LLM, bạn hiếm khi huấn luyện từ đầu. Vòng lặp này vẫn là phần lõi bên trong `Trainer` của Hugging Face và LoRA. LoRA chỉ thay đổi tập trọng số nhận gradient.

### Câu hỏi tự kiểm tra

- Chuyện gì xảy ra nếu bỏ `optimizer.zero_grad()`, và khi nào người ta cố ý làm vậy?
- Phân biệt `model.eval()` với `torch.no_grad()`.
- GPU chỉ chứa được batch 8 nhưng bạn muốn hiệu ứng của batch 32. Làm thế nào?
