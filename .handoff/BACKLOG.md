# Backlog

Chỉ mục việc đang mở. Mỗi dòng trỏ tới nơi chứa chi tiết, không chép nội dung vào đây. Việc nào xong thì xoá dòng đó; nơi chứa chi tiết cũ thì ghi rõ trong dòng.

## Deploy Steps & Cấu hình Môi trường Production (Chờ Owner chạy trên hạ tầng thật)

- Kiểm tra và áp dụng các migration Turso trên production (luôn xem dry-run `yarn db:migrate` trước khi `yarn db:migrate --apply`): `0000_baseline.sql`, `0001_ordered_roadmap_sections.sql` (`ADR-0024`), `0002_phase4_provenance_and_relations.sql` (`ADR-0017`), `0003_phase5_fsrs_review.sql` (`ADR-0025`): `docs/DEPLOY_ENV.md`, `.handoff/PLAN-cgent-master-roadmap.md`.
- Biến môi trường tuỳ chọn/mới trên Vercel, Render & GitHub Actions: `CONNECTOR_ENCRYPTION_KEY` + Redirect URI `/api/v1/connectors/gmail/callback` (cho Gmail/GitHub Connectors), `R2_PRIVATE_BUCKET_NAME` (cho snapshot chống link rot & cache embedding), `CRON_SECRET` + `APP_BASE_URL` (cho `.github/workflows/news-hourly-cron.yml`), `OPENAI_COMPAT_*` (khi bật provider LLM giá rẻ): `docs/DEPLOY_ENV.md`.
- Thứ tự deploy hai chiều khi lên bản mới: deploy **Render `roadmap-rag-assistant` → Vercel Next.js → `news-ingest-worker`** (đảm bảo Render có `/mcp/retrieve` & `/mcp/action-queue` trước khi Next.js mở allowlist proxy theo `ADR-0027`): `.handoff/PLAN-cgent-master-roadmap.md`, `.handoff/PLAN-cgent-mcp.md`.
- Kích hoạt **CGent MCP Server** trên máy cá nhân của `Owner`: chạy `yarn mcp:build` rồi đăng ký `packages/cgent-mcp/dist/index.js` kèm `CGENT_BASE_URL` + `CGENT_ADMIN_API_KEY` vào Global MCP config của Claude Code / Antigravity theo hướng dẫn tại `packages/cgent-mcp/README.md`.

## Kịch bản Manual Test trên Thiết bị & OAuth Thật

- Test thủ công cần thiết bị Android/iOS thật hoặc Google OAuth thật (`tests/manual/README.md`):
  - Android PWA Quick Share (`N22–N26`) & nhấn giữ nút Lưu (`NF7`): `tests/manual/news-inbox.md`.
  - PWA Welcome Splash trên Android thật (`W6–W8`): `tests/manual/pwa-welcome-splash.md`.
  - Google OAuth `gmail.readonly` thật (`AC-4`): `tests/manual/abot-add-context.md`.
  - Smoke test sau rollout cho `owner-memory.md` (`M1–M17`), `publication.md` (`PB2, PB6–PB8, PB10–PB11`), `lesson-status.md`, `global-search.md` (`S1–S6`), `lesson-docs-layout.md` (`L1–L8`).

## Phạm vi Đang Khoá / Tạm Hoãn

- **Cris AI & Portfolio** (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`): giữ ngoài phạm vi theo `AGENTS.md` cho tới khi hệ sinh thái CGent/Cbot hoàn tất; chấp nhận khả năng lệch tông màu `--color-steel*` trên `/portfolio` sau khi hợp nhất token Phase 2.
- Nhánh local cũ chưa xoá bằng `-d` (`feat/pwa-fb-brand-splash` lệch với `origin/feat/pwa-fb-brand-splash`) và các worktree riêng ngoài workspace chính: giữ nguyên cho Owner tự quyết xoá bằng `-D` hoặc `git worktree remove` khi không còn cần đối chiếu.
