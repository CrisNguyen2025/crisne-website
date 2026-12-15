---
title: LLM-as-a-Judge
lessonId: ops-mid-01
topicSlug: ai-architecture
section: "04. Tầng Ops & Đánh giá (LLMOps) · Trung cấp"
template: standard
sources:
  - https://arxiv.org/abs/2306.05685
---

## Tổng quan & Bài toán

Câu trả lời của LLM đúng theo nhiều cách diễn đạt, nên so chuỗi với đáp án mẫu đánh trượt cả câu đúng. Nhờ người chấm thì chính xác hơn nhưng không thể làm ở mỗi lần đổi prompt.

LLM-as-a-Judge dùng một LLM chấm đầu ra theo rubric cho trước. Kỹ thuật này đứng giữa hai cách trên: rẻ và nhanh hơn người, hiểu nghĩa tốt hơn so chuỗi. Đổi lại, judge cũng là một mô hình có thể sai, nên bản thân judge cần được đánh giá.

## Cơ chế hoạt động

Một judge cần ba phần: rubric cụ thể, dữ liệu để đối chiếu, và định dạng đầu ra máy đọc được.

**Các kiểu chấm:**

- **Theo tiêu chí:** chấm từng câu trả lời trên thang điểm hoặc đạt/trượt. Hợp để chặn regression.
- **So cặp:** chọn câu tốt hơn giữa A và B. Ổn định hơn khi chênh lệch nhỏ, hợp để so hai prompt.
- **Có đáp án tham chiếu:** kiểm tra từng ý bắt buộc có mặt hay không. Ít mơ hồ nhất.

**Thiên lệch đã biết:**

| Thiên lệch | Biểu hiện | Cách giảm |
|---|---|---|
| Vị trí | Ưu tiên câu đứng trước khi so cặp | Chấm hai lần với thứ tự đảo |
| Độ dài | Ưu tiên câu dài | Ghi rõ trong rubric, chấm theo từng ý |
| Tự ưu ái | Chấm cao câu do chính model đó sinh ra | Dùng model khác nhà cung cấp |

## Ví dụ & Áp dụng thực tế

Judge của Abot chấm bốn tiêu chí: `faithfulness` (1 đến 5, có căn cứ trong context), `relevance` (1 đến 5, đúng câu hỏi), `facts` (đủ các ý bắt buộc) và `refusal` (từ chối đúng lúc). Điểm 4 trở lên là đạt, và câu trả lời phải đạt mọi tiêu chí áp dụng được.

Bốn chi tiết thiết kế đáng áp dụng lại:

- **Judge chỉ ra tầng bị lỗi.** Mỗi ý bắt buộc có thêm cờ `in_context`. Ý vắng ở cả context lẫn câu trả lời là lỗi retrieval. Ý có trong context mà câu trả lời bỏ qua là lỗi generation.
- **Đảo nhà cung cấp.** Câu trả lời do Gemini sinh sẽ được model trên Groq chấm, và ngược lại.
- **Judge hỏng không tính là trượt.** Timeout, rate limit hoặc JSON sai được ghi vào nhóm `unavailable`, vì chúng không nói gì về chất lượng câu trả lời.
- **Prompt của judge có phiên bản.** `JUDGE_VERSION` nằm trong khoá cache, nên đổi rubric thì điểm cũ không bị dùng lại.

**Hiệu chuẩn với nhãn người.** Bộ đánh giá có 22 câu trả lời cố định kèm nhãn, gồm 16 đạt và 6 trượt. Tỷ lệ đồng thuận thô dễ gây hiểu nhầm trên tập lệch như vậy: một judge luôn cho đạt vẫn khớp 16/22, tức 73%. Cohen's kappa trừ đi phần đồng thuận do may rủi:

```python
kappa = (p_agree - p_chance) / (1 - p_chance)
# Judge luôn cho đạt: p_agree = p_chance = 0.727, kappa = 0
```

## Lưu ý & Trade-off

> [!WARNING]
> Hai loại sai của judge có giá khác nhau. Cho trượt một câu đúng làm tốn thời gian xem lại. Cho đạt một câu sai đưa lỗi ra production. Hãy theo dõi riêng tỷ lệ `false pass`, đừng chỉ nhìn tỷ lệ đồng thuận.

**Dùng kiểm tra bằng code trước.** Định dạng JSON, link tồn tại, trích dẫn hợp lệ, chuỗi cấm đều kiểm được bằng code, rẻ và cho kết quả giống nhau ở mọi lần chạy. Dành judge cho phần cần hiểu nghĩa.

**Điểm số dao động.** Temperature 0 vẫn có thể cho kết quả khác nhau giữa các lần chạy. Nên chạy lặp để biết độ dao động trước khi đặt ngưỡng chặn. Abot để ngưỡng judge trong một profile riêng, chỉ bật khi cần: trung bình faithfulness từ 4.0, mọi câu cần từ chối phải được từ chối, và tối đa 1 câu `false pass`. Lần chạy mặc định không chặn theo judge.

**Thang điểm rộng tạo cảm giác chính xác giả.** Judge khó phân biệt 7 với 8 trên thang 10 một cách nhất quán. Câu hỏi đạt/trượt cho từng tiêu chí dễ hiệu chuẩn hơn và dễ hành động hơn.

**Cỡ mẫu quyết định độ tin cậy.** Với 22 nhãn, đổi ý một câu làm tỷ lệ đồng thuận dịch khoảng 4,5 điểm phần trăm. Kết quả như vậy chỉ nên dùng để định hướng.

### Câu hỏi tự kiểm tra

- Judge đồng thuận với người 90%. Bạn cần biết thêm gì trước khi tin con số này?
- Điểm faithfulness giảm sau khi đổi embedding model. Làm sao xác định lỗi nằm ở retrieval?
- Tiêu chí nào nên kiểm bằng code thay vì giao cho judge?
