# Backlog

Chỉ mục việc đang mở. Mỗi dòng trỏ tới nơi chứa chi tiết, không chép nội dung vào đây. Việc nào xong thì xoá dòng đó; nơi chứa chi tiết cũ thì ghi rõ trong dòng.

## Deploy Steps & Cấu hình Môi trường Production (Chờ Owner chạy trên hạ tầng thật)

- **News · Cron và Coding Agent** · [Phát hành Next.js, worker, MCP và kiểm chứng nguồn thật](./PLAN-news-scan-agent.md#phát-hành).
- **News · Lưu trữ và Đã bỏ qua** (`IMPLEMENTED`, P1–P4) · [Migration 0004 trước Next.js và các bước kiểm chứng còn mở](./PLAN-news-archived-dismissed.md#điều-kiện-phát-hành).
- Biến môi trường tuỳ chọn/mới trên Vercel, Render & GitHub Actions: `CONNECTOR_ENCRYPTION_KEY` + Redirect URI `/api/v1/connectors/gmail/callback` (cho Gmail/GitHub Connectors), `R2_PRIVATE_BUCKET_NAME` (cho snapshot chống link rot & cache embedding), `CRON_SECRET` + `APP_BASE_URL` (cho `.github/workflows/news-hourly-cron.yml`), `OPENAI_COMPAT_*` (khi bật provider LLM giá rẻ), `CBOT_READONLY_MODE` (mặc định `true` trên Vercel + Render, `ADR-0031`): `docs/DEPLOY_ENV.md`.
- Thứ tự deploy cho tính năng lưu nguồn TikTok từ `/share` (`ADR-0032`, 0 migration Turso, 0 ENV mới): deploy **Vercel Next.js trước → `news-ingest-worker` sau** (kiểm `MEDIA_PROXY_URL` nếu worker prod chạy trên IP datacenter bị TikTok chặn): `.handoff/PLAN-tiktok-share-channel-auto-summary.md`.
- Thứ tự deploy cho capture Agent-Authored và job `extract` (`ADR-0035`, 0 migration Turso, 0 ENV mới): deploy **Vercel Next.js trước → `news-ingest-worker` sau**; trong khoảng giữa job `extract` nằm `pending` (item đã `ready`, chưa có snapshot R2). Sau khi worker lên, kiểm tra một lần `cgent_capture_news_url` kèm `tldr` + `takeaways` cho ra job `done` và `extractedTextR2Key`: `docs/adr/0035-agent-authored-news-capture-extract-only-job.md`.
- Thứ tự deploy hai chiều khi lên bản mới: deploy **Render `roadmap-rag-assistant` → Vercel Next.js → `news-ingest-worker`** (đảm bảo Render có `/mcp/retrieve` & `/mcp/action-queue` trước khi Next.js mở allowlist proxy theo `ADR-0027`, `ADR-0028`): `.handoff/PLAN-cgent-master-roadmap.md`, `.handoff/PLAN-cgent-mcp.md`.
- **Abot · Quota embedding** (local gặp 429 ngày 2026-12-21): kiểm loại giới hạn của key trên trang quota Gemini và số trace có `embedding_degraded` trên Langfuse. Code liên quan: `roadmap-rag-assistant/rag_service/core/retrieval/hybrid.py` (`_query_embedding`).

## Plan đang làm

- **Publication · Topic và Section** (code xong; migration `0007` đã áp dụng lên Turso 2026-12-22; sau deploy `yarn mcp:build` rồi kết nối lại cgent, PB16–PB20 trên môi trường thật): `.handoff/PLAN-publication-topic-section.md`.
- **Publication · Agent đọc link và Publish Lesson trên mobile** (code xong, 0 migration, 0 ENV mới; Next.js đã deploy 2026-12-22 (`121ed0a`); còn kết nối lại MCP cgent, PB12 trên điện thoại thật và PB15): `.handoff/PLAN-publication-agent-read.md`.
- **News · Topic lưu JD từ Facebook** (Phase 2 code xong, chờ deploy **Next.js trước → `news-ingest-worker` sau**; Phase 3 hoãn): `.handoff/PLAN-news-jd-topic.md`.
- **News · Hai mức tóm tắt** (video share ngắn, bài qua MCP chi tiết; code xong, 0 migration, 0 ENV mới, chờ deploy **Next.js → `news-ingest-worker` → `yarn mcp:build` rồi kết nối lại cgent**). Sau deploy: share một video, kiểm bản ngắn, rồi ghi bản chi tiết qua cgent và xem bản ngắn còn trong lịch sử phân tích. Code: `is_brief_summary` trong `news-ingest-worker/news_worker/summarizer.py`, `lib/news/agent.ts`, `packages/cgent-mcp/src/editorial-contract.ts`.

## Kịch bản Manual Test trên Thiết bị & OAuth Thật

- Test thủ công cần thiết bị Android/iOS thật hoặc Google OAuth thật (`tests/manual/README.md`):
  - Android PWA Quick Share (`N22–N29`) & nhấn giữ nút Lưu (`NF7`): `tests/manual/news-inbox.md`.
  - PWA Welcome Splash trên Android thật (`W6–W8`): `tests/manual/pwa-welcome-splash.md`.
  - Google OAuth `gmail.readonly` thật (`AC-4`): `tests/manual/abot-add-context.md`.
  - Smoke test sau rollout cho `owner-memory.md` (`M1–M17`), `publication.md` (`PB2, PB6–PB8, PB10–PB11`), `lesson-status.md`, `global-search.md` (`S1–S6`), `lesson-docs-layout.md` (`L1–L8`).

## Kế hoạch Đang Chờ Duyệt & Phạm vi Tạm Hoãn

- **Digest · Ôn theo mục và bậc nhớ** (đã merge, migration `0006` đã chạy trên Turso; chờ chạy thật trên trình duyệt và điện thoại) · [Plan](./PLAN-digest-memory-tiers.md)
- **Digest · Hôm nay** · [P0–P1, chờ thử thiết bị thật](./specs/TASK-digest-one-hand-01.md) · [Phiên một tay](./PLAN-digest-one-hand.md) · [P2 A/B/C đã lưu 9 câu được duyệt trên Turso, chờ QA thiết bị thật](./PLAN-digest-interactive-abc.md).

- **Lộ trình Chiến lược CGent Giai đoạn Kế tiếp (`Phase 6 → Phase 9`, `COMPLETED`, đã merge vào `main`):** [`.handoff/PLAN-cgent-next-horizon.md`](./PLAN-cgent-next-horizon.md) (đã hoàn tất `ADR-0033` + `ADR-0034`, `KH-1..4`, `CB-1..4`, `NW-1..4`).
- **Cris AI & Portfolio** (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`): giữ ngoài phạm vi theo `AGENTS.md` cho tới khi hệ sinh thái CGent/Cbot hoàn tất; chấp nhận khả năng lệch tông màu `--color-steel*` trên `/portfolio` sau khi hợp nhất token Phase 2.
- **Agent CQRS Pha 2:** phần chính đã thực hiện ở Phase 8 (`CB-1` gỡ `draftNewsLesson`, gắn telemetry `cbot_readonly_mode`, dọn `PY-RUFF C901`); cờ `CBOT_READONLY_MODE` vẫn giữ mặc định `true` để tương thích ngược cấu hình deploy: `docs/adr/0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md`.
- Nhánh local cũ chưa xoá bằng `-d` (`feat/pwa-fb-brand-splash` lệch với `origin/feat/pwa-fb-brand-splash`) và các worktree riêng ngoài workspace chính: giữ nguyên cho Owner tự quyết xoá bằng `-D` hoặc `git worktree remove` khi không còn cần đối chiếu.

## Việc Còn Mở trên Dữ liệu CGent

- **Statement-level `KnowledgeProvenance` cho phần còn lại của Topic `harness`:** 4/5 nguồn sơ cấp đã whitelist (`github.com/walkinglabs/learn-harness-engineering`, `anthropic.com/engineering/effective-harnesses-for-long-running-agents`, `github.com/openai/codex`, `github.com/deepseek-ai/deepseek-harness`) đã capture và gắn `KnowledgeProvenance` vào 5 bài cốt lõi; còn `https://openai.com/index/harness-engineering/` kẹt `Lỗi xử lý worker`, và các URL từng bài giảng trên `walkinglabs.github.io` bị chặn bởi whitelist (`Domain "walkinglabs.github.io" chưa nằm trong whitelist`). Cần Owner mở whitelist cho `walkinglabs.github.io` và/hoặc deploy `ADR-0035` (`tldr` + `takeaways` từ Coding Agent) nếu muốn gắn statement-level Provenance cho toàn bộ 21 bài.
- **Topic `go`, Phase 2:** bài về `crypto` / `tls` / `netip`; biên dịch lại ví dụ generic method bằng Go 1.27 (máy đang có 1.25.6). Chi tiết: [mục 6 của brief](./specs/BRIEF-cgent-topic-5w1h-template.md).
