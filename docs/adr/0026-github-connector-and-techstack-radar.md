---
status: accepted
---

# GitHub Repo Connector và Techstack Radar theo dõi phụ thuộc thực tế của Owner

Mở rộng ADR-0021 và hoàn thiện Giai đoạn 3 của lộ trình Second Brain. Bên cạnh việc theo dõi bản phát hành công khai qua `News Source` (`github_release`), `Owner` cần hệ thống tự nhận diện những thư viện và phiên bản thực tế đang chạy trong các dự án của mình để gợi ý đúng bài học thiếu (`target`) hoặc bài cần cập nhật khi nâng cấp phiên bản.

## Quyết định

- **Mở rộng `OwnerConnector` với `provider = "github"`:** Tái sử dụng kiến trúc mã hoá token `AES-256-GCM` bằng `CONNECTOR_ENCRYPTION_KEY` tại tầng Next.js (ADR-0021). Token GitHub chỉ có quyền đọc metadata/manifest và **không bao giờ** đi sang tiến trình Python, trình duyệt hay log/trace.
- **Chỉ đọc file khai báo phụ thuộc, không index mã nguồn vào RAM:** Next.js chỉ truy xuất các file manifest nhẹ (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`) của danh sách tối đa 10 repository do `Owner` chọn trong `configJson`, trích danh sách tên gói và phiên bản hiện hành cùng phần chênh lệch (`added`, `upgraded`) so với lần quét trước. Toàn bộ mã nguồn dự án không bao giờ được nạp vào `HybridRagEngine` (ADR-0006).
- **Techstack Radar (`/radar`, Owner-only):** Cbot đối chiếu danh sách phụ thuộc thực tế từ GitHub Connector với `OwnerMemory` (`kind = "techstack"`) và danh mục `Topic`/`Lesson`:
  - Phụ thuộc đang dùng nhưng chưa có Lesson tương ứng được gợi ý tạo bài `target` (luôn đi qua `Preview -> ok`).
  - Phụ thuộc vừa nâng phiên bản lớn (`major`/`minor` có breaking change) mà Lesson tương ứng đang ở `known` được gợi ý ôn tập hoặc bổ sung nội dung mới.
- **Quan hệ tiên quyết (`prerequisite`):** Mở rộng `KnowledgeRelation.relationType` thêm giá trị `prerequisite` (chỉ `Owner` thấy, ADR-0017) để biểu diễn thứ tự bài học nền tảng trước bài nâng cao và cải thiện thứ tự gợi ý trong `/next` và `/radar`.

## Considered Options

- **Quét tự động toàn bộ repository trong tài khoản GitHub qua webhook:** đòi hỏi quyền rộng, endpoint webhook công khai và dễ quét nhầm repo fork/thử nghiệm không phản ánh techstack thật của Owner.
- **Đồng bộ tự động phụ thuộc thẳng vào `RoadmapItem` không cần duyệt:** vi phạm bất biến Human-in-the-loop của Cbot và dễ tạo hàng loạt bài rác cho các thư viện phụ trợ nhỏ (`eslint-*`, `@types/*`).

## Consequences

- Không cần tạo bảng mới cho Connector (tái sử dụng `OwnerConnector` với `provider = "github"`), bổ sung các route `/api/v1/connectors/github/*` tự kiểm `requireWriteAccess` và lệnh `/radar` trong Cbot.
- `Visitor` hoàn toàn bị chặn khỏi mọi dữ liệu của GitHub Connector và quan hệ `prerequisite` ở cả tầng Gateway Next.js lẫn Python.
