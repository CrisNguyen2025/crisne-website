---
status: accepted
---

# Đồng bộ Gmail Newsletter vào `/news` (Opt-in) và Giám sát Techstack (`Techstack Watch` & `SemVer Radar`)

Mở rộng [`ADR-0016`](0016-private-news-reader-and-ingest-pipeline.md), [`ADR-0021`](0021-gmail-connector-owner-only.md), [`ADR-0023`](0023-multi-platform-news-source-discovery.md) và [`ADR-0026`](0026-github-connector-and-techstack-radar.md) nhằm nối trực tiếp dữ liệu từ hai `Connector` của `Owner` (`github` và `gmail`) vào phễu `/news` và `/radar`, đồng thời giữ nguyên mô hình **Agent CQRS (`ADR-0031`)** (`0` LLM write token phía server).

## Sơ đồ Luồng Liên thông `Connector` ↔ `/news` ↔ `/radar`

```mermaid
flowchart LR
    GitHub["OwnerConnector (provider=github)\nManifest Only + SemVer Major"] -->|"cachedDetectedTech + cachedTechVersions"| Radar["Cbot /radar (version_drift SemVer)"]
    GitHub -->|"Gợi ý github_release + badge Đang dùng"| NewsUI["/news & SourcesManagerSheet"]
    Gmail["OwnerConnector (provider=gmail)\nnewsletterEnabled=true (Opt-in)"] -->|"Chặn OTP/2FA/Hoa don + maskPII"| GmailSync["Next.js /api/news/gmail/sync\n(0 LLM, khong qua Worker)"]
    GmailSync -->|"origin=gmail + R2 private snapshot"| NewsInbox["/news Inbox (Triage & cgent-mcp)"]
```

## Quyết định

- **Đồng bộ Gmail Newsletter vào `/news` là cơ chế Opt-in nghiêm ngặt trên Next.js Gateway (`NW-4`):**
  - **Tắt mặc định (`fail closed`):** Chỉ chạy khi `OwnerConnector` (`provider = "gmail"`) đang ở trạng thái `connected`, `newsletterEnabled = true` trong `configJson`, và `Owner` đã cấu hình ít nhất một địa chỉ/domain trong `newsletterSenders` hoặc nhãn cho phép trong `newsletterLabelIds`.
  - **Lọc cứng nội dung nhạy cảm & khử `PII` trước khi lưu:** Mọi email khớp từ khoá OTP, 2FA, mã xác minh, đặt lại mật khẩu, cảnh báo bảo mật, hoá đơn, biên lai hoặc thông báo ngân hàng/thanh toán đều bị bỏ qua tuyệt đối bởi bộ lọc xác định `isSensitiveNewsletterEmail`. Nội dung hợp lệ đi qua `maskPII` trước khi đưa phần thân sạch lên private Cloudflare R2 (`news-raw/<id>.txt`) và lưu bản ghi `NewsItem` với `origin = "gmail"`, `canonicalUrl = "gmail://message/<id>"`, `ingestStatus = "ready"`, `reviewStatus = "published"`.
  - **Giữ bất biến ranh giới `news-ingest-worker` (`ADR-0016`, `ADR-0023`):** Worker Python độc lập không giữ OAuth token Gmail, không chạm Turso database và không đọc danh sách `Topic` / `Lesson`. Quá trình kéo newsletter tốn **0 LLM token phía server**; `Owner` sơ tuyển trên `/news` và chưng cất vào `Lesson` qua Coding Agent IDE + `packages/cgent-mcp` (`ADR-0031`).
  - **Cứng hoá `web_changelog` (`discovery.py`):** Thu hẹp vùng quét liên kết bài viết vào `<main>` / `<article>` (bỏ qua `<nav>`, `<header>`, `<footer>`, `<aside>`), trích xuất `publishedAt` chuẩn UTC ISO-8601 từ `<time datetime>`, JSON-LD `datePublished` hoặc URL date pattern để mốc `crawlSince` (`ADR-0032`) lọc nhất quán trên mọi nguồn `SourceDiscoveryJob`.

- **Liên thông GitHub Techstack Watch giữa `/radar` và `/news` (`NW-3` & `CB-4`):**
  - `scanGithubTechstack` bóc thêm phiên bản SemVer major (`cachedTechVersions`) từ các tệp manifest được phép (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`) và lưu gọn danh sách `cachedDetectedTech` / `cachedTechVersions` trong `OwnerConnector.configJson` (`0` migration DDL).
  - `/news` dùng `cachedDetectedTech` (nạp SSR cho `Owner`, `0` fetch trong `useEffect`) để gợi ý 1 chạm nguồn `github_release` (kèm `crawlSince = now`) trong `SourcesManagerSheet` và gắn nhãn xác định `Đang dùng: <Tech>` trên `NewsCard`.
  - `/radar` (`techstack_radar.py`) bổ sung phát hiện `version_drift` khi phiên bản major thực tế trong repo lớn hơn phiên bản mà `Lesson` hiện có đang ghi nhận, giúp `Owner` rà soát bài cũ qua IDE MCP hoặc `/quiz`.

- **Cách ly `Actor` (`ADR-0002`, `ADR-0019`, `ADR-0022`):**
  - `Visitor` và các trang `Publication` `/p/<token>` không bao giờ thấy `cachedDetectedTech`, badge `"Đang dùng"`, `NewsItem` có `origin = "gmail"` hay bất kỳ endpoint cấu hình/đồng bộ nào của `Connector`.

## Considered Options

- **Đẩy Gmail OAuth token hoặc raw email sang `news-ingest-worker`:** Bị loại bỏ vì vi phạm nguyên tắc tối thiểu đặc quyền của `ADR-0016` và `ADR-0021`.
- **Tạo bảng Prisma mới để cache danh sách công nghệ GitHub:** Không cần thiết vì `OwnerConnector.configJson` chỉ có duy nhất một bản ghi `provider = "github"` của `Owner`.

## Consequences

- `Owner` có thể chuẩn hoá truy vấn Gmail đa ngữ (`/gmail`), nhận cảnh báo lệch phiên bản major trên `/radar`, theo dõi ngay các repo release từ stack đang chạy, và thu nhận bản tin kỹ thuật Gmail an toàn vào `/news` với `0` LLM write token phía server.
- Cần bổ sung `POST /api/news/gmail/sync` (`Owner`-only) và mở rộng `NewsOriginSchema` thêm `"gmail"`.
