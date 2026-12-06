# PLAN: CGent MCP Server — Cầu Nối Tri Thức & Thực Thi Cho Coding Agent IDE

- **Trạng thái:** `COMPLETED` (Đã hoàn thành toàn bộ Batch 1 → Batch 3 trên nhánh `feat/cgent-mcp`)
- **Ngày lập:** `2026-12-06` · **Cập nhật:** `2026-12-06`
- **Mốc codebase đối chiếu:** `feat/cgent-master-roadmap` @ `2b943e9`
- **Phạm vi liên quan:** `tooling`, `roadmap-assistant-abot`, `roadmap-learning`, `knowledge-acquisition`, `auth-security`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/README.md`](../docs/README.md), [`.handoff/BACKLOG.md`](./BACKLOG.md), [`ADR-0002`](../docs/adr/0002-roadmap-assistant-access-via-proxy.md), [`ADR-0017`](../docs/adr/0017-owner-only-statement-provenance.md), [`ADR-0020`](../docs/adr/0020-rovo-owner-memory-and-observations.md), [`ADR-0025`](../docs/adr/0025-spaced-repetition-and-weekly-digest.md), [`ADR-0026`](../docs/adr/0026-github-connector-and-techstack-radar.md), [`ADR-0027`](../docs/adr/0027-cgent-stdio-mcp-server.md)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Xây dựng `packages/cgent-mcp` chạy giao thức MCP qua `stdio` gắn vào cấu hình Global MCP của IDE để các Coding Agent của `Owner` ở mọi dự án có thể: (1) tự đọc `Owner Memory` và `Lesson` từ CGent làm chuẩn thực thi, (2) kéo hàng đợi hành động từ `/digest`, `/radar`, `contradicts` về IDE, và (3) đúc kết kiến thức mới từ IDE ngược về CGent qua Next.js Gateway (`x-admin-key`) mà không bọc qua tầng chat LLM trung gian.

**Làm (In-Scope):**

- Ban hành `ADR-0027` chốt kiến trúc Thin `stdio` MCP qua Next.js Gateway, phân tách 5 Read tools + 4 Change tools và bảo vệ `Provenance`.
- Mở 2 endpoint JSON không-LLM cho `Owner` trên `Cbot` (`POST /mcp/retrieve`, `POST /mcp/action-queue`), mở allowlist proxy `/api/roadmap-assistant/[...path]` và bổ sung `GET /api/v1/roadmaps/items/[id]` (nhận `id` hoặc `slug`).
- Xây dựng `packages/cgent-mcp` biên dịch ra `dist/index.js` kèm bộ chuyển đổi `HTML <-> Markdown`, fallback tìm kiếm từ khoá khi Python cold-start, bảo vệ `Provenance` (`writeMode = "append"` mặc định) và bộ kiểm thử tự động.

**Không làm (Out-of-Scope):**

- Không chạm phạm vi đang khoá của **Cris AI** (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`, `app/api/chat/feedback/route.ts`).
- Không mở công cụ xoá (`delete_topic`, `delete_lesson`) hay quản lý link `Publication` (`/p/<token>`) trên MCP; không gọi thẳng cổng Python `8000` hay kết nối trực tiếp Turso.

---

## 2. Tiến độ Batch / Spec (`Living Progress`)

| Batch       | Nhánh            | Nội dung                                                                                                                                                                                                           | Phụ thuộc | Trạng thái |
| :---------- | :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------- | :--------- |
| **Batch 1** | `feat/cgent-mcp` | Ban hành `ADR-0027`, mở `POST /mcp/retrieve` & `POST /mcp/action-queue` trên FastAPI + Next.js Proxy (`OWNER_ONLY_PATHS`), `GET /api/v1/roadmaps/items/[id]` và `GET /api/v1/roadmaps/signals` kèm pytest + vitest | `2b943e9` | `DONE`     |
| **Batch 2** | `feat/cgent-mcp` | Khởi tạo `packages/cgent-mcp`, HTTP Gateway client có timeout + fallback `/api/v1/search` & `/api/v1/roadmaps/signals`, bộ chuyển `HTML <-> Markdown` và 5 Read tools (`#1..#5`)                                   | Batch 1   | `DONE`     |
| **Batch 3** | `feat/cgent-mcp` | Hoàn thiện 4 Change tools (`#6..#9`) kèm bảo vệ `Provenance`, script `yarn mcp:build`, đồng bộ `DEPLOY_ENV.md` + `cris-code-intel`, và vượt qua toàn bộ cổng `verify-ci` + `cris-doctor`                           | Batch 2   | `DONE`     |

---

## 3. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

| Kiểm tra                | Trạng thái | Chi tiết / Yêu cầu đồng bộ                                                                                                                                                                                          |
| :---------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **ADRs & Bất biến**     | `Tuân thủ` | Đã ban hành `ADR-0027`; tuân thủ chặt `ADR-0002` (qua proxy Next.js + `x-admin-key`), `ADR-0010` (đổi `status` không re-index), `ADR-0017` (bảo toàn marker `Provenance`), `ADR-0020` (lọc bảo mật `Owner Memory`). |
| **Glossary**            | `Tuân thủ` | Giữ đúng thuật ngữ chuẩn (`Topic`, `Section`, `Lesson`, `Lesson Status`, `Owner Memory`, `Provenance`, `News Item`, `Change`), không dùng từ cấm `_Avoid_`.                                                         |
| **Dual-Service / RAG**  | `Bắt buộc` | Đồng bộ Pydantic (`schemas.py`) ↔ Zod (`packages/cgent-mcp`); mọi thao tác ghi đi qua `/api/v1/*` và `/api/ingest` để giữ nguyên `notifyRoadmapChanged()` / `notifyOwnerMemoryChanged()`.                           |
| **Database & Turso**    | `Không`    | Tái sử dụng hoàn toàn schema hiện có của Phase 0–5, không phát sinh DDL hay migration mới.                                                                                                                          |
| **Code Intel & Doctor** | `Bắt buộc` | Cập nhật `cris-workspace-map.json` + `CRIS_WORKSPACE_MAP.md`, cấu hình `knip.json` / `eslint.config.mjs` nhận diện `packages/cgent-mcp`, pass `yarn intel status` & `yarn doctor --check`.                          |

---

## 4. Quyết định đã chốt (`Decision Log`)

| #   | Vấn đề                                                 | Quyết định của Owner                                                                                                          | Ngày & Căn cứ                                                                           |
| :-- | :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| 1   | Thứ tự thực hiện so với lộ trình tổng thể              | Tách nhánh `feat/cgent-mcp` ngay sau khi Phase 5 (`2b943e9`) hoàn tất                                                         | `2026-12-06` — Tận dụng trực tiếp logic `/digest` (`ADR-0025`) và `/radar` (`ADR-0026`) |
| 2   | Chế độ mặc định của `cgent_save_lesson` khi sửa bài cũ | Mặc định `writeMode = "append"`, chỉ ghi đè toàn văn khi truyền `writeMode = "replace"` + `confirmOverwrite = true`           | `2026-12-06` — Bảo toàn tuyệt đối `<span data-provenance-ref>` (`ADR-0017`)             |
| 3   | Đích kết nối hàng ngày của Global MCP trên IDE         | Cấu hình ở Global MCP trên máy riêng của `Owner`, trỏ thẳng vào Production CGent qua `CGENT_BASE_URL` + `CGENT_ADMIN_API_KEY` | `2026-12-06` — Dùng xuyên mọi dự án mà không cần bật server local (`ADR-0027`)          |

---

## 5. Phát hiện Thực tế & Ghi chú Verify (`Surprises & Discoveries`)

- `GET /api/v1/roadmaps/items/[id]/provenance` (`app/api/v1/roadmaps/items/[id]/provenance/route.ts:98-106`) đã trả gộp cả `provenances`, `orphans` lẫn `relations` (`prerequisite`, `contradicts`, `relates`) trong một lần đọc.
- `app/api/v1/roadmaps/items/[id]/content/route.ts:12` dùng phương thức `PATCH` (không phải `PUT`), còn `app/api/v1/roadmaps/items/[id]/route.ts` chưa có handler `GET` nên cần bổ sung `GET` hỗ trợ tra cứu `O(1)` theo `id`, `slug` hoặc `SlugRedirect`.
