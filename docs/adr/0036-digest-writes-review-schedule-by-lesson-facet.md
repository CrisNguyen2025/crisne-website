---
status: accepted
---

# `/digest` ghi lịch ôn và hỏi theo từng mục của Lesson

Mở rộng [`ADR-0025`](0025-spaced-repetition-and-weekly-digest.md). ADR-0025 đổi lịch qua Quiz với bước `Preview -> ok`. `/digest` là nơi `Owner` ôn nhanh hằng ngày nhưng không ghi gì, nên ôn xong bài vẫn đến hạn như cũ, và mỗi bài luôn hỏi cùng một đoạn.

## Quyết định

- `/digest` được ghi lịch ôn của một Lesson `known` khi `Owner` tự chấm từng bài. Không cần bước `Preview -> ok`; thay bằng hoàn tác và kiểm tra xung đột trước khi ghi. Quyền ghi vẫn chỉ của `Owner`, Lesson Status không đổi, không re-index.
- Mỗi lần ôn hỏi một mục của Lesson: nội dung chính, cơ chế, ví dụ, lưu ý. Nhớ thì lần sau hỏi mục kế, quên thì hỏi lại đúng mục đó. Mục sẽ hỏi lưu ở `RoadmapItem.reviewFacet`, Owner-only như các trường lịch ôn khác.
- Lịch vẫn tính cho cả Lesson. Bậc nhớ trên giao diện (Chưa ôn, Mới nhớ, Quen, Chắc, Vững) là nhãn tính từ `reviewIntervalDays`, không lưu và không phải Lesson Status.
- Gửi lại cùng một lần chấm không được tính lịch lần hai. DB đã đổi ở nơi khác thì giữ lịch trong DB, không ghi đè.

## Considered Options

- Suy ra mục từ bậc nhớ, không thêm cột: trong mô phỏng chỉ hỏi lại đúng mục vừa quên khoảng một nửa số lần.
- Lịch riêng cho từng mục: chính xác hơn, nhưng cần bảng mới và số lượt ôn tăng tới bốn lần.
- Giữ `/digest` chỉ đọc, chuyển sang Quiz để ghi lịch: mỗi bài mất thêm một phiên chat, không hợp với việc ôn nhanh bằng một tay.

## Consequences

- Tự chấm có thể dễ dãi hơn Quiz. Quiz vẫn là cách kiểm tra kỹ.
- Có migration `0006`: thêm một cột nullable, không backfill. Phải chạy trên Turso trước khi deploy Next.js, vì Prisma Client mới đọc cột này ở mọi truy vấn Lesson không chọn trường. Rollback code thì cột thừa không ảnh hưởng.
- Quiz và các nguồn khác vẫn ghi lịch như cũ và không đổi `reviewFacet`.
