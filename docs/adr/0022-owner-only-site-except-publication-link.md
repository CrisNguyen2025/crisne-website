---
status: accepted
---

# Site chỉ dành cho Owner, trừ Publication link

Thay ADR-0019. Ngày 2026-12-01, Owner muốn gửi một News Item cho người khác đọc ngay, không cần đăng nhập. Sau này Lesson cũng cần làm được như vậy. Site vẫn chỉ dành cho Owner, chỉ thêm một ngoại lệ là **Publication**: một link unlisted dạng `/p/<token>`, Owner tạo cho từng News Item (sau này cho từng Lesson). Ai có link thì đọc được bản read-only của đúng mục đó.

Ngoài `/p/<token>`, mọi điều ADR-0019 đã chốt vẫn giữ: không có Public News, không có trang danh sách cho Visitor. Visitor chưa đăng nhập chỉ vào được `/login`, `/p/<token>` và các đường dẫn kỹ thuật (manifest, service worker, health check, cron).

## Quyết định

- **Một khái niệm chung cho mọi loại nội dung.** Bảng `Publication` giữ `token` duy nhất. Mỗi loại nội dung có một cột FK riêng, nullable, unique, `onDelete: Cascade` (`newsItemId` trước, `roadmapItemId` khi làm Lesson). Mỗi mục có tối đa một link.
- **Nội dung live.** Trang `/p/<token>` đọc bản hiện tại của mục gốc mỗi lần mở, không lưu snapshot.
- **Token là quyền đọc duy nhất.** Token sinh từ 24 byte ngẫu nhiên (`base64url`). Token không tạo session hay cookie, không mở `/api/*`, không mở trang nào khác. Token sai, mục đã bị xoá hoặc mục không còn đủ điều kiện hiển thị đều trả cùng một 404.
- **Thu hồi bằng cách xoá.** Unpublish xoá dòng `Publication`, link chết ngay. Publish lại sinh token mới, link cũ không sống lại.
- **Chỉ trả các trường được phép.** Mỗi loại nội dung có một adapter chọn đúng danh sách trường được phép hiển thị. Dữ liệu riêng của Owner không bao giờ tới trang: `personalNote`, tags, News Source, trạng thái review/read, Lesson Status (ADR-0010), Provenance (ADR-0017).
- **Không lan rộng.** Trang dùng `noindex, nofollow`, `referrer: no-referrer`, không render layout của Owner (sidebar, Roadmap Assistant, nút sửa). Vẫn có OpenGraph để app chat hiện thẻ xem trước.
- **Middleware chỉ mở thêm đúng tiền tố `/p/`.** Không dùng `/p` (thiếu `/`), vì như vậy sẽ mở luôn `/portfolio`.

## Considered Options

- **Mở trang gốc (`/news`, `/[topicSlug]/[lessonSlug]`) cho Visitor:** Owner copy đúng URL đang xem là gửi được. Nhưng mỗi trang phải tự chọn phần nào ẩn với Visitor, và kho tri thức bị mở theo từng trang chứ không theo từng mục. Đây là hướng ADR-0019 đã bỏ.
- **Dùng lại `NewsItem.isPublic`/`publicAt`:** đây là cột riêng của News, không dùng chung cho Lesson được, và không có token nên ai đoán được slug là đọc được.
- **Snapshot lúc publish:** an toàn khi đang sửa dở nhưng phải lưu và đồng bộ một bản nội dung thứ hai. Chưa có nhu cầu.
- **Polymorphic `entityType` + `entityId` không FK:** dễ thêm loại nội dung, nhưng job purge News Item 14 ngày và thao tác xoá Lesson phải tự dọn `Publication`. Thiếu bước dọn này thì sẽ còn dòng mồ côi.
- **Link có hạn dùng (`expiresAt`):** chưa có nhu cầu. Sau này cần thì thêm một cột và một điều kiện khi tra token.

## Consequences

- Thêm bảng `Publication` vào `prisma/schema.prisma`, `prisma/init-turso.sql`, fixture test SQL và chạy script migration lên Turso trước khi deploy.
- Ai cầm link cũng đọc được, kể cả khi link bị chuyển tiếp. Rủi ro chính là lộ link chứ không phải đoán token. Owner tự thu hồi khi cần.
- Cột `isPublic`, `publicAt`, `slug` của `NewsItem` vẫn giữ như ADR-0019, code vẫn không đọc và ghi `isPublic`/`publicAt`.
- Phần cách ly Visitor trong ADR-0002, ADR-0010, ADR-0012, ADR-0015, ADR-0017 vẫn giữ.
- Những việc còn treo từ ADR-0019 vẫn treo, cần Owner quyết riêng: route `/api/*` có header `x-internal-key`/`x-admin-key` phải tự kiểm quyền, và sitemap, robots, JSON-LD của Lesson vẫn giả định Visitor đọc được.
