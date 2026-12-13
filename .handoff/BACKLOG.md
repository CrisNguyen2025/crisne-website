# Backlog

Chỉ mục việc đang mở. Mỗi dòng trỏ tới nơi chứa chi tiết, không chép nội dung vào đây. Việc nào xong thì xoá dòng đó; nơi chứa chi tiết cũ thì ghi rõ trong dòng.

## Deploy Steps & Cấu hình Môi trường Production (Chờ Owner chạy trên hạ tầng thật)

- Biến môi trường tuỳ chọn/mới trên Vercel, Render & GitHub Actions: `CONNECTOR_ENCRYPTION_KEY` + Redirect URI `/api/v1/connectors/gmail/callback` (cho Gmail/GitHub Connectors), `R2_PRIVATE_BUCKET_NAME` (cho snapshot chống link rot & cache embedding), `CRON_SECRET` + `APP_BASE_URL` (cho `.github/workflows/news-hourly-cron.yml`), `OPENAI_COMPAT_*` (khi bật provider LLM giá rẻ), `CBOT_READONLY_MODE` (mặc định `true` trên Vercel + Render, `ADR-0031`): `docs/DEPLOY_ENV.md`.
- Thứ tự deploy cho tính năng lưu nguồn TikTok từ `/share` (`ADR-0032`, 0 migration Turso, 0 ENV mới): deploy **Vercel Next.js trước → `news-ingest-worker` sau** (kiểm `MEDIA_PROXY_URL` nếu worker prod chạy trên IP datacenter bị TikTok chặn): `.handoff/PLAN-tiktok-share-channel-auto-summary.md`.
- Thứ tự deploy hai chiều khi lên bản mới: deploy **Render `roadmap-rag-assistant` → Vercel Next.js → `news-ingest-worker`** (đảm bảo Render có `/mcp/retrieve` & `/mcp/action-queue` trước khi Next.js mở allowlist proxy theo `ADR-0027`, `ADR-0028`): `.handoff/PLAN-cgent-master-roadmap.md`, `.handoff/PLAN-cgent-mcp.md`.

## Kịch bản Manual Test trên Thiết bị & OAuth Thật

- Test thủ công cần thiết bị Android/iOS thật hoặc Google OAuth thật (`tests/manual/README.md`):
  - Android PWA Quick Share (`N22–N29`) & nhấn giữ nút Lưu (`NF7`): `tests/manual/news-inbox.md`.
  - PWA Welcome Splash trên Android thật (`W6–W8`): `tests/manual/pwa-welcome-splash.md`.
  - Google OAuth `gmail.readonly` thật (`AC-4`): `tests/manual/abot-add-context.md`.
  - Smoke test sau rollout cho `owner-memory.md` (`M1–M17`), `publication.md` (`PB2, PB6–PB8, PB10–PB11`), `lesson-status.md`, `global-search.md` (`S1–S6`), `lesson-docs-layout.md` (`L1–L8`).

## Kế hoạch Đang Chờ Duyệt & Phạm vi Tạm Hoãn

- **Lộ trình Chiến lược CGent Giai đoạn Kế tiếp (`Phase 6 → Phase 9`, `COMPLETED`, đã merge vào `main`):** [`.handoff/PLAN-cgent-next-horizon.md`](./PLAN-cgent-next-horizon.md) (đã hoàn tất `ADR-0033` + `ADR-0034`, `KH-1..4`, `CB-1..4`, `NW-1..4`).
- **Cris AI & Portfolio** (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`): giữ ngoài phạm vi theo `AGENTS.md` cho tới khi hệ sinh thái CGent/Cbot hoàn tất; chấp nhận khả năng lệch tông màu `--color-steel*` trên `/portfolio` sau khi hợp nhất token Phase 2.
- **Agent CQRS Pha 2:** phần chính đã thực hiện ở Phase 8 (`CB-1` gỡ `draftNewsLesson`, gắn telemetry `cbot_readonly_mode`, dọn `PY-RUFF C901`); cờ `CBOT_READONLY_MODE` vẫn giữ mặc định `true` để tương thích ngược cấu hình deploy: `docs/adr/0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md`.
- Nhánh local cũ chưa xoá bằng `-d` (`feat/pwa-fb-brand-splash` lệch với `origin/feat/pwa-fb-brand-splash`) và các worktree riêng ngoài workspace chính: giữ nguyên cho Owner tự quyết xoá bằng `-D` hoặc `git worktree remove` khi không còn cần đối chiếu.
