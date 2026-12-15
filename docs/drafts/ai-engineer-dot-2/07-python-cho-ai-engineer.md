---
title: Python cho AI Engineer
topicSlug: backend-roadmap
section: null
status: target
template: implementation
skill: PYTHON
sources:
  - https://docs.python.org/3/library/asyncio-task.html
  - https://docs.python.org/3/howto/free-threading-python.html
---

## Mục tiêu & Yêu cầu

Ứng dụng AI dành phần lớn thời gian chờ: chờ LLM sinh token, chờ API embedding, chờ database. Phần kỹ năng Python tạo khác biệt ở vai trò này là chạy nhiều việc chờ cùng lúc mà không vượt quota, giữ dữ liệu đúng kiểu, và xử lý lỗi để một dịch vụ ngoài hỏng không kéo sập cả hệ thống.

**Chọn đúng mô hình đồng thời:**

| Loại việc | Công cụ | Ví dụ |
|---|---|---|
| Chờ I/O, thư viện có async | `asyncio` | Gọi LLM, HTTP, database async |
| Chờ I/O, thư viện chỉ có sync | `asyncio.to_thread` | SDK cũ, đọc file |
| Tính toán nặng bằng Python | `ProcessPoolExecutor` | Parse hàng nghìn PDF |
| Tính toán ma trận | NumPy, PyTorch | Embedding, cosine hàng loạt |

Bản CPython mặc định có GIL, nên tại mỗi thời điểm chỉ một thread chạy bytecode Python. Thread vẫn có ích cho I/O vì GIL được nhả ra trong lúc chờ. Bản free-threaded bỏ GIL nhưng là bản build riêng, cần kiểm tra thư viện có hỗ trợ không.

## Các bước triển khai

**Bước 1: Giới hạn số lời gọi đồng thời.** `gather` trên 1.000 tài liệu sẽ bắn 1.000 request cùng lúc và nhận lỗi 429. Semaphore giữ số request trong giới hạn:

```python
import asyncio

async def embed_all(texts, embed, limit=8, timeout=10):
    gate = asyncio.Semaphore(limit)

    async def one(text):
        async with gate:
            return await asyncio.wait_for(embed(text), timeout)

    return await asyncio.gather(*(one(t) for t in texts), return_exceptions=True)
```

`return_exceptions=True` giữ lại kết quả thành công khi vài lời gọi lỗi. Bên gọi phải lọc các phần tử là exception, nếu không lỗi sẽ bị nuốt.

**Bước 2: Đặt timeout kèm phương án dự phòng.** Bước rerank của Abot chờ tối đa 8 giây. Quá hạn hoặc lỗi thì trả về thứ tự ban đầu:

```python
async def rerank_or_keep(rerank, query, matches, timeout=8.0):
    try:
        return await asyncio.wait_for(rerank(query, matches), timeout)
    except Exception:
        return matches
```

Cách bắt lỗi rộng này chỉ phù hợp cho bước không bắt buộc, và nên kèm log để biết tần suất lỗi.

**Bước 3: Stream bằng async generator.** `yield` từng mảnh giúp người dùng thấy chữ ngay, và bộ nhớ không phải giữ toàn bộ câu trả lời.

**Bước 4: Khai báo kiểu ở ranh giới.** Dùng Pydantic cho dữ liệu đến từ bên ngoài như request, JSON của LLM, biến môi trường. Bên trong hệ thống, `dataclass` và type hint nhẹ hơn và đủ dùng.

**Bước 5: Khoá phiên bản.** Ghi phiên bản Python và thư viện vào repo, để máy cá nhân, CI và production chạy giống nhau.

## Kiểm thử & Lỗi thường gặp

**Chặn event loop.** Gọi hàm sync chậm bên trong `async def` làm mọi request khác đứng chờ:

```python
async def query_vector(embedder, text):
    # embedder.embed_query là hàm sync có gọi mạng
    return await asyncio.to_thread(embedder.embed_query, text)
```

Abot dùng đúng cách này cho bước tính embedding của câu hỏi và cho việc dựng lại index ở nền.

**Task nền biến mất.** Event loop chỉ giữ tham chiếu yếu tới task, nên task không được lưu lại có thể bị dọn trước khi xong:

```python
TASKS = set()

def spawn(coro):
    task = asyncio.create_task(coro)
    TASKS.add(task)
    task.add_done_callback(TASKS.discard)
    return task
```

| Lỗi | Dấu hiệu | Cách xử lý |
|---|---|---|
| Quên `await` | Cảnh báo `coroutine was never awaited` | Bật lint, đọc cảnh báo trong test |
| Tham số mặc định là `[]` | Dữ liệu dính giữa các lần gọi | Dùng `None` rồi tạo mới bên trong |
| Nuốt `CancelledError` | Task không dừng khi client ngắt | Bắt `Exception`, tránh `BaseException` |
| Trạng thái toàn cục theo request | Lẫn dữ liệu giữa người dùng | `contextvars.ContextVar` |

> [!WARNING]
> Không test bằng API thật trong CI. Hãy truyền hàm gọi LLM vào như tham số, rồi thay bằng bản giả trả kết quả cố định. Hàm `embed_all` ở trên test được theo cách đó.

### Câu hỏi tự kiểm tra

- `asyncio` có giúp một vòng lặp tính cosine thuần Python chạy nhanh hơn không?
- Vì sao cần cả semaphore lẫn timeout khi gọi API LLM hàng loạt?
- Một endpoint async bỗng chậm khi có nhiều người dùng. Bạn tìm lời gọi chặn event loop bằng cách nào?
