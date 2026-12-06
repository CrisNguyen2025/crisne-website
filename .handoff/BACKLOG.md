# Backlog

Chỉ mục việc đang mở. Mỗi dòng trỏ tới nơi chứa chi tiết, không chép nội dung vào đây. Việc nào xong thì xoá dòng đó; nơi chứa chi tiết cũ thì ghi rõ trong dòng.

## Lộ trình tổng thể hiện hành (`Phase 0 → Phase 5`)

- Lộ trình tổng thể đa pha cho **CGent & Cbot** (Phase 0 ổn định nền & bảo mật, Phase 1 cost observability + cheap LLM + router overhaul, Phase 2 hợp nhất Brand tokens + gỡ `antd`/`react-toastify`/`motion` + `RoadmapSection` có thứ tự, Phase 3 sổ cái migration Turso + R2 embedding cache + worker telemetry, Phase 4 thu thập đa nguồn phi-RSS + chống link rot + `contradicts`, Phase 5 FSRS-lite `/digest` + GitHub Techstack Radar `/radar`): `.handoff/PLAN-cgent-master-roadmap.md`, `.handoff/PLAN-second-brain.md`.

## Deploy Steps & Cấu hình Môi trường Production (Chờ Owner chạy trên hạ tầng thật)

- Kiểm tra và áp dụng các migration Turso trên production (luôn xem dry-run trước khi `--apply`): `Rovo Owner Memory` (`ADR-0020`), `Gmail Connector & contextJson` (`ADR-0021`), `Multimodal News Analyses & SourceDiscoveryJob` (`073d97a`, `ADR-0023`), và các migration mới trong `prisma/migrations-turso/`: `docs/DEPLOY_ENV.md`, `.handoff/PLAN-cgent-master-roadmap.md`.
- Biến môi trường tuỳ chọn/mới trên Vercel & Render: `CONNECTOR_ENCRYPTION_KEY` + Redirect URI `/api/v1/connectors/gmail/callback` (cho Gmail/GitHub Connectors), `R2_PRIVATE_BUCKET_NAME` (cho snapshot chống link rot & cache embedding), `GITHUB_TOKEN` (tăng rate limit GitHub Releases), `OPENAI_COMPAT_*` (khi bật provider LLM giá rẻ): `docs/DEPLOY_ENV.md`.
- Thứ tự deploy hai chiều khi lên bản mới: các endpoint nội bộ mới của Cbot (`/internal/*`) deploy **Render `roadmap-rag-assistant` trước Vercel Next.js**; các endpoint hàng đợi mới của Next.js (`/api/news/sources/jobs/*`) deploy **Vercel Next.js trước `news-ingest-worker`** (`ADR-0023`).

## Kịch bản Manual Test trên Thiết bị & OAuth Thật

- Test thủ công cần thiết bị Android/iOS thật hoặc Google OAuth thật (`tests/manual/README.md`):
  - Android PWA Quick Share (`N22–N26`) & nhấn giữ nút Lưu (`NF7`): `tests/manual/news-inbox.md`.
  - PWA Welcome Splash trên Android thật (`W6–W8`): `tests/manual/pwa-welcome-splash.md`.
  - Google OAuth `gmail.readonly` thật (`AC-4`): `tests/manual/abot-add-context.md`.
  - Smoke test sau rollout cho `owner-memory.md` (`M1–M17`), `publication.md` (`PB2, PB6–PB8, PB10–PB11`), `lesson-status.md`, `global-search.md` (`S1–S6`), `lesson-docs-layout.md` (`L1–L8`).

## Phạm vi Đang Khoá / Tạm Hoãn

- **Cris AI & Portfolio** (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`): giữ ngoài phạm vi theo `AGENTS.md` cho tới khi hệ sinh thái CGent/Cbot hoàn tất; chấp nhận khả năng lệch tông màu `--color-steel*` trên `/portfolio` sau khi hợp nhất token Phase 2.
- Nhánh local cũ chưa xoá bằng `-d` (`feat/pwa-fb-brand-splash` lệch với `origin/feat/pwa-fb-brand-splash`) và các worktree riêng ngoài workspace chính: giữ nguyên cho Owner tự quyết xoá bằng `-D` hoặc `git worktree remove` khi không còn cần đối chiếu.
