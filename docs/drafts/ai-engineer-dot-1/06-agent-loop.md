---
title: Agent Loop
lessonId: rag-adv-02
topicSlug: ai-architecture
section: "03. Tầng RAG + Agent Layer · Nâng cao"
template: standard
sources:
  - https://arxiv.org/abs/2210.03629
  - https://www.anthropic.com/engineering/building-effective-agents
---

## Tổng quan & Bài toán

Một lời gọi LLM trả lời được câu hỏi, nhưng không sửa được một bug: việc đó cần đọc file, chạy test, xem lỗi, sửa, rồi chạy lại. Số bước và thứ tự bước chỉ lộ ra trong lúc làm.

Agent loop giải quyết lớp bài toán này bằng cách đặt LLM trong một vòng lặp: mô hình chọn hành động, chương trình thực thi, kết quả quay lại context, và mô hình quyết định bước tiếp theo cho tới khi xong việc hoặc chạm giới hạn.

## Cơ chế hoạt động

```python
messages = [system, user_goal]
for step in range(MAX_STEPS):
    reply = llm(messages, tools=TOOLS)
    messages.append(reply)
    if not reply.tool_calls:
        return reply.text
    for call in reply.tool_calls:
        result = execute(call)            # kiểm quyền, timeout, bắt lỗi
        messages.append(tool_result(call.id, result))
return stop("Hết số bước cho phép")
```

Bốn thành phần quyết định chất lượng của vòng lặp:

- **Tool:** hành động mô hình được phép làm. Mô tả tool là một phần của prompt.
- **Trạng thái:** lịch sử bước, kết quả tool, kế hoạch. Phần này phình dần nên cần cắt gọn hoặc tóm tắt.
- **Điều kiện dừng:** hoàn thành, hết số bước, hết ngân sách token, hết thời gian, hoặc lặp lại cùng một hành động.
- **Tín hiệu kiểm chứng:** kết quả test, mã lỗi, schema validator. Agent chỉ tự sửa được khi môi trường báo cho agent biết đã sai ở đâu.

ReAct là mẫu prompt nền của vòng lặp này: mô hình xen kẽ suy luận và hành động, và mỗi quan sát mới điều chỉnh suy luận kế tiếp.

## Ví dụ & Áp dụng thực tế

CGent dùng cả hai kiểu kiến trúc và tách chúng theo mức rủi ro.

**Abot là workflow cố định.** Mỗi lượt chat đi qua các bước đã định sẵn trong code: phân loại ý định, truy xuất, dựng prompt, sinh câu trả lời, hậu kiểm. LLM điền nội dung cho từng bước, còn code giữ thứ tự. Kết quả dễ test, chi phí mỗi lượt gần như biết trước.

**Coding Agent trong IDE chạy agent loop.** Khi biên soạn Lesson, agent tự quyết định tìm bài trùng, đọc bài cũ, đọc nguồn, rồi ghi qua MCP server `cgent-mcp`. Số bước thay đổi theo từng bài.

Ranh giới giữa hai bên được chốt bằng một ADR: Abot mặc định chỉ đọc, còn việc biên soạn nội dung đi qua MCP hoặc giao diện web. Nội dung độc hại lẫn trong tin tức hay email do đó không có đường để khiến Abot ghi vào database.

| | Workflow | Agent loop |
|---|---|---|
| Ai chọn bước tiếp theo | Code | LLM |
| Chi phí, độ trễ | Ổn định | Dao động theo số bước |
| Cách test | Test từng bước | Đánh giá cả quỹ đạo và kết quả cuối |
| Hợp với | Quy trình biết trước | Nhiệm vụ mở, có tín hiệu kiểm chứng |

## Lưu ý & Trade-off

**Sai số cộng dồn.** Nếu mỗi bước đúng 95% và các bước độc lập, chuỗi 10 bước chỉ đúng trọn vẹn khoảng 60%. Giảm số bước và thêm điểm kiểm chứng giữa chừng thường hiệu quả hơn viết prompt dài hơn.

> [!WARNING]
> Mọi agent loop cần giới hạn cứng về số bước, token và thời gian, đặt trong code. Câu "hãy dừng khi xong" trong prompt không phải một cơ chế bảo vệ.

**Thử lại phải an toàn.** Tool ghi dữ liệu cần idempotency key hoặc bước kiểm tra trùng, vì vòng lặp có thể gọi lại cùng một hành động sau timeout.

**Hành động khó đảo ngược cần người duyệt.** Xoá dữ liệu, gửi email và thanh toán nên dừng lại chờ xác nhận, kèm bản xem trước nội dung sẽ thay đổi.

**Bắt đầu từ mức đơn giản nhất.** Thứ tự nên thử: một lời gọi LLM, workflow nhiều bước, rồi mới tới agent loop. Chỉ lên mức sau khi số đo cho thấy mức trước không đủ.

### Câu hỏi tự kiểm tra

- Một quy trình luôn gồm 4 bước giống nhau. Bạn chọn workflow hay agent loop, vì sao?
- Agent gọi cùng một tool 12 lần với cùng tham số. Bạn phát hiện và chặn bằng cách nào?
- Đánh giá một agent cần những chỉ số nào ngoài "kết quả cuối đúng hay sai"?
