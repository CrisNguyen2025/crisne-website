---
title: FastAPI cho AI Service
topicSlug: backend-roadmap
section: "02. API Design & Communication"
status: target
template: implementation
skill: BACKEND-API
sources:
  - https://fastapi.tiangolo.com/advanced/events/
  - https://fastapi.tiangolo.com/async/
---

## Mục tiêu & Yêu cầu

API bọc quanh LLM khác API CRUD ở ba điểm: mỗi request có thể kéo dài hàng chục giây, câu trả lời cần stream, và mỗi lời gọi đều tốn tiền. FastAPI hợp với các yêu cầu đó vì chạy trên ASGI, hỗ trợ async từ đầu và kiểm tra dữ liệu bằng Pydantic.

Một AI service sẵn sàng chạy thật cần:

- Kiểm tra đầu vào, có giới hạn độ dài.
- Xác thực trước khi gọi model.
- Stream câu trả lời, có sự kiện báo lỗi và báo xong.
- Nạp tài nguyên một lần khi khởi động.
- Endpoint health không phụ thuộc vào LLM.

## Các bước triển khai

**Bước 1: Khởi tạo tài nguyên trong lifespan.** Client HTTP, index và model được tạo một lần, rồi đóng gọn khi tắt.

```python
import hmac
import json
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

async def fake_llm(message):
    for word in ("Xin", "chào"):
        yield word

@asynccontextmanager
async def lifespan(app):
    app.state.llm = fake_llm
    app.state.api_key = "test-key"  # bản thật đọc từ biến môi trường
    yield

app = FastAPI(lifespan=lifespan)
```

**Bước 2: Khai báo schema có giới hạn.** Giới hạn độ dài chặn request cố ý làm tăng chi phí token.

```python
class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
```

**Bước 3: Xác thực bằng dependency.** `hmac.compare_digest` so sánh trong thời gian không phụ thuộc nội dung. Key chưa cấu hình thì từ chối hết.

```python
def require_key(request: Request, x_api_key: str = Header(default="")):
    expected = request.app.state.api_key
    if not expected or not hmac.compare_digest(x_api_key.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
```

**Bước 4: Stream bằng Server-Sent Events.**

```python
def sse(event, payload):
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"

@app.post("/chat/stream", dependencies=[Depends(require_key)])
async def chat_stream(body: ChatRequest, request: Request):
    async def events():
        try:
            async for token in request.app.state.llm(body.message):
                yield sse("token", {"text": token})
            yield sse("done", {})
        except Exception:
            yield sse("error", {"message": "Không tạo được câu trả lời"})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )

@app.get("/health")
async def health():
    return {"status": "ok"}
```

Khi đã gửi byte đầu tiên, mã HTTP 200 không đổi được nữa. Lỗi giữa chừng vì vậy phải đi qua sự kiện `error` trong stream. Header `X-Accel-Buffering: no` yêu cầu Nginx không gom dữ liệu.

**Abot áp dụng các bước này như sau:** lifespan khởi động việc dựng index ở nền, middleware kiểm tra khoá nội bộ cho mọi đường dẫn trừ `/health`, và browser chỉ đi qua proxy Next.js nên khoá không lộ ra client.

## Kiểm thử & Lỗi thường gặp

`TestClient` dùng trong khối `with` sẽ chạy cả lifespan, và LLM giả giúp test nhanh, không tốn phí:

```python
from fastapi.testclient import TestClient

def test_chat_stream():
    with TestClient(app) as client:
        assert client.post("/chat/stream", json={"message": "hi"}).status_code == 401
        headers = {"x-api-key": "test-key"}
        assert client.post("/chat/stream", json={"message": ""}, headers=headers).status_code == 422
        body = client.post("/chat/stream", json={"message": "hi"}, headers=headers).text
        assert body.count("event: token") == 2
        assert "event: done" in body
```

| Lỗi | Nguyên nhân | Cách xử lý |
|---|---|---|
| Cả service đứng khi một request chậm | Gọi hàm sync trong `async def` | Khai báo `def` thường hoặc dùng `asyncio.to_thread` |
| Stream hiện ra một lần ở cuối | Proxy gom dữ liệu | Tắt buffering, kiểm tra nén gzip |
| Lộ thông tin nội bộ | Gửi `str(exc)` cho client | Trả thông báo chung, ghi chi tiết vào log |
| Tốn token sau khi người dùng rời đi | Generator không dừng | Đảm bảo việc huỷ truyền tới lời gọi LLM |

FastAPI chạy endpoint khai báo bằng `def` trong thread pool, nên hàm sync chậm ở đó không chặn event loop.

> [!WARNING]
> Mỗi worker là một tiến trình riêng với bộ nhớ riêng. Bốn worker nạp bốn bản index, và lịch sử hội thoại lưu trong RAM sẽ lệch giữa các worker. Hãy đưa trạng thái dùng chung ra database hoặc Redis.

### Câu hỏi tự kiểm tra

- LLM lỗi sau khi đã stream được nửa câu. Client biết bằng cách nào?
- Khi nào khai báo endpoint bằng `def`, khi nào bằng `async def`?
- Endpoint `/health` có nên gọi thử LLM không?
