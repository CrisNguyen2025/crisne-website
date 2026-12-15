---
title: Kiến trúc Transformer
topicSlug: ml-foundations
section: "03. NLP & Transformer"
status: target
template: standard
skill: TRANSFORMER
sources:
  - https://arxiv.org/abs/1706.03762
  - https://arxiv.org/abs/2104.09864
  - https://arxiv.org/abs/2305.13245
---

## Tổng quan & Bài toán

Trước Transformer, mạng RNN đọc câu theo từng từ. Cách đó không song song hoá được khi huấn luyện và thông tin ở đầu câu phai dần khi câu dài.

Transformer giải quyết cả hai vấn đề bằng self-attention: mỗi token nhìn trực tiếp mọi token khác trong một phép nhân ma trận. Kiến trúc này đứng sau embedding model, reranker và hầu hết LLM hiện nay.

## Cơ chế hoạt động

**Self-attention.** Mỗi token được chiếu thành ba vector: Query (đang tìm gì), Key (có thông tin gì) và Value (nội dung sẽ chuyển đi). Công thức:

`Attention(Q, K, V) = softmax(Q · Kᵀ / √d_k) · V`

Tích `Q · Kᵀ` cho điểm liên quan giữa từng cặp token. Softmax biến điểm thành trọng số có tổng bằng 1. Kết quả là trung bình có trọng số của các Value. Phép chia cho `√d_k` giữ điểm số không quá lớn, vì softmax trên giá trị lớn gần như chỉ chọn một token và làm gradient tiến về 0.

```python
import math

def attention(Q, K, V, causal=False):
    d_k = len(K[0])
    output = []
    for i, q in enumerate(Q):
        scores = [sum(a * b for a, b in zip(q, k)) / math.sqrt(d_k) for k in K]
        if causal:
            scores = [s if j <= i else -math.inf for j, s in enumerate(scores)]
        exps = [math.exp(s) for s in scores]
        weights = [e / sum(exps) for e in exps]
        output.append([sum(w * v[c] for w, v in zip(weights, V)) for c in range(len(V[0]))])
    return output
```

**Causal mask** gán điểm âm vô cực cho các token phía sau, nên mô hình sinh văn bản không nhìn trước được đáp án.

**Các thành phần còn lại của một khối:**

- **Multi-head:** chạy nhiều attention song song, mỗi head có thể học một kiểu quan hệ riêng.
- **Feed-forward:** mạng hai lớp áp dụng riêng cho từng token, chiếm phần lớn tham số.
- **Residual và layer norm:** giữ gradient ổn định để xếp chồng hàng chục lớp.
- **Thông tin vị trí:** attention không phân biệt thứ tự, nên vị trí phải được thêm vào. Nhiều LLM hiện nay dùng RoPE, xoay Query và Key theo vị trí.

**Ba biến thể:**

| Biến thể | Attention | Dùng cho | Ví dụ |
|---|---|---|---|
| Encoder | Nhìn hai chiều | Embedding, phân loại, rerank | BERT |
| Decoder | Chỉ nhìn về trước | Sinh văn bản | GPT, Llama |
| Encoder-decoder | Kết hợp qua cross-attention | Dịch, tóm tắt | T5 |

## Ví dụ & Áp dụng thực tế

**KV cache và bộ nhớ khi phục vụ.** Sinh token thứ n cần Key và Value của mọi token trước đó. KV cache lưu lại để không tính lặp. Dung lượng ước tính:

`2 × số lớp × số head KV × kích thước head × số token × số byte`

Với mô hình 32 lớp, 32 head KV, mỗi head 128 chiều, kiểu 16-bit, mỗi token tốn 0.5 MiB. Một hội thoại 8.192 token tốn 4 GiB cho riêng cache. Grouped-Query Attention cho nhiều head Query dùng chung một head Key-Value. Giảm từ 32 xuống 8 head KV thì cache còn 1 GiB.

Con số này giải thích ba hiện tượng khi vận hành LLM: context dài làm giảm số người dùng phục vụ đồng thời, prompt caching tiết kiệm được chi phí vì phần đầu prompt giống nhau có thể dùng lại cache, và token đầu tiên chậm hơn các token sau vì phải xử lý toàn bộ prompt.

**Prompt caching đòi hỏi phần đầu ổn định.** Abot đặt chỉ dẫn cố định lên trước, nội dung thay đổi như bộ nhớ, lịch sử và tài liệu nằm phía sau. Chỉ cần chèn thời gian hiện tại vào đầu prompt là mất khả năng dùng lại cache.

## Lưu ý & Trade-off

**Chi phí attention tăng theo bình phương độ dài.** Gấp đôi số token thì số cặp cần tính tăng gấp bốn. Các kỹ thuật như FlashAttention giảm chi phí bộ nhớ và tăng tốc, còn số phép tính vẫn theo bình phương.

> [!WARNING]
> Không nên đọc trọng số attention như lời giải thích đầy đủ cho quyết định của mô hình. Thông tin còn đi qua nhiều head, residual và feed-forward.

**Context window lớn không đảm bảo dùng tốt.** Mô hình nhận được 1 triệu token vẫn có thể bỏ sót chi tiết nằm giữa. Cần đo trên tác vụ thật trước khi thay RAG bằng context dài.

### Câu hỏi tự kiểm tra

- Vì sao phải chia cho `√d_k`?
- Vì sao embedding model thường dùng encoder, còn chatbot dùng decoder?
- Tăng context từ 8K lên 32K ảnh hưởng thế nào tới bộ nhớ GPU và số request đồng thời?
