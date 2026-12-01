# Backlog

Chỉ mục việc đang mở. Mỗi dòng trỏ tới nơi chứa chi tiết, không chép nội dung vào đây. Việc nào xong thì xoá dòng đó; nơi chứa chi tiết cũ thì ghi rõ trong dòng.

## Abot & Knowledge Acquisition

- News Factory (Abot viết bản nháp có cấu trúc khi đưa News Item vào Lesson, Bước 3 `Bản nháp`, lối tắt nhấn giữ `Lưu`, đã gỡ `AddToLessonSheet` và `/api/news/[id]/integrate`): 4 batch đã code và verify trên nhánh `feat/news-factory` ngày 2026-12-01, **chưa commit**. Còn: commit (tách phần news chưa commit trước đó của Dev); deploy `roadmap-rag-assistant` (`/internal/draft-news-lesson`) trước Next.js; chạy manual NF1–NF7 trong `tests/manual/news-inbox.md` (NF7 cần Android và iOS thật); risk chưa sửa: timeout Abot 20s × 2 lần thử vượt 25s của Next.js, cost LLM của bản nháp không vào trace Langfuse, `draftNewsLesson` lỗi HTTP thì mất `lessonContent`: `.handoff/PLAN-news-factory.md`.
- Vòng đời News Inbox → Process Tuần (`Flow 2+`) → `Lưu trữ (savedArchived)` & Auto-Purge 14 ngày (`Đã bỏ qua`): đã lưu toàn bộ code (5 batch, gồm `Abot gợi ý nhóm` Topic-first + tạo Topic inline + validation tiếng Việt), schema DDL/indexes/tombstone, test tự động, sync `cris-code-intel` và migration Turso (`yarn db:news-process --apply`) trên nhánh **`feat/news-weekly-process`** (chưa merge/push `main`, 2026-11-29). Cần cover tiếp: test browser live luồng `New Group` + tạo Topic inline, chạy full Python `pytest`/evals, deploy `roadmap-rag-assistant` (`/internal/suggest-news-groups`) trước/cùng Next.js, và chạy manual test `N17–N21` trong `tests/manual/news-inbox.md`: `.handoff/PLAN-news-weekly-process.md`.

- Nút `+ Add Context` góc trái Abot (`Actions` Slash kèm `/quiz` suggest `Topic` + kết nối 1 `Gmail Connector` với Agent + cột `ThreadMessage.contextJson`): code, schema, test tự động UI/route/Python và sync map đã hoàn tất (2026-11-27). Còn bước Owner review dry-run rồi chạy `yarn db:abot-context-connector --apply` lên Turso, thêm `CONNECTOR_ENCRYPTION_KEY` + Redirect URI `/api/v1/connectors/gmail/callback` trên Vercel/GCP, và chạy manual test thật `AC-4` trong `tests/manual/abot-add-context.md`: `.handoff/PLAN-abot-add-context.md`, `docs/adr/0021-abot-add-context-slash-actions-and-gmail-connector.md`.

- Rovo Owner Memory (`ADR-0020`): code, schema, evals và test tự động đã hoàn tất (2026-11-26). Còn bước Owner review dry-run rồi chạy `yarn db:rovo-owner-memory --apply` lên Turso và chạy manual test `M14–M17` trong `tests/manual/owner-memory.md`: `docs/adr/0020-rovo-owner-memory-and-observations.md`.
- Knowledge Acquisition Phase 3 (`KnowledgeRelation` / `Related Lessons`, `POST /internal/match-lessons`, Abot truy ngược `Lesson → External Source` cho Owner): code và schema Turso (`KnowledgeRelation`) đã hoàn tất (xác nhận `yarn db:knowledge-relations` dry-run `Schema already up to date` ngày 2026-11-26): `.handoff/PLAN-knowledge-acquisition.md`.
- RSS/Atom nguồn ngoài (`/news`): Tier 1 (platform URL mapping, JSON Feed, dry-run `/api/news/sources/preview`, phân loại lỗi, xoá N+1 cron) đã triển khai (2026-11-25). Còn Tier 2–3 (`allowExternalLinks` + DNS pinning, per-source `fetchIntervalMinutes` & runner dày hơn 1 lần/ngày): `.handoff/RESEARCH-external-rss-config.md` (PROPOSAL).
- Abot đọc được toàn bộ Lesson (`TASK-abot-lesson-chunks-001`, đã lên `main` @ `0b8626f`): còn `deploy_steps` trên host production (`ADMIN_API_KEY`, persistent disk `EMBEDDING_CACHE_PATH`, thứ tự deploy Next.js trước Python) và kiểm case 9 trong `tests/manual/rag-index-sync.md`.
- Worker `/news` chưa đọc được bài ảnh TikTok (`/photo/`, slideshow): yt-dlp báo `Unsupported URL` nên ra `metadata_only`. Đã lên `main` @ `f337ba1` (2026-11-28, kèm nút Thử lại cho tin lỗi), còn chạy manual `N15`, `N16` trong `tests/manual/news-inbox.md`: `.handoff/specs/TASK-tiktok-photo-post-001.md`.
- Quick share TikTok bằng PWA (service worker nhận share POST `/share/quick`, lưu ngầm, tự đóng hoặc 1 lần Back): code + test xong trên nhánh `feat/pwa-quick-share` (2026-11-29, chưa commit). Còn commit/merge/deploy, rồi chạy N22–N26 trong `tests/manual/news-inbox.md` trên Android thật (cài lại PWA để nhận manifest mới). App Android/bong bóng hoãn: `.handoff/PLAN-android-quick-share.md` (`ARCHIVED`, quyết định #7).
- Publication `/p/<token>` cho News Item (ADR-0022): code Phase 1–3 đã lên `main` @ `406e523` và đã chạy `yarn db:publication --apply` lên Turso (`PRAGMA foreign_keys: 1`, 2026-12-01). Còn chạy manual test PB2, PB6–PB8, PB10–PB11 trong `tests/manual/publication.md`. Lesson sau này: thêm cột `roadmapItemId` + adapter. Lỗi có sẵn phát hiện khi kiểm: `prisma/dev.db` đã cũ, CSS dev thiếu rule `tinder-*` (mục 6 của plan): `.handoff/PLAN-publication.md`.
- Knowledge Acquisition Phase 2 (đa `sourceType`, R2 private snapshot, tách job `ingest`/`process`): hoãn tới khi Phase 1 & Phase 3 được dùng ổn định: `.handoff/PLAN-knowledge-acquisition.md`.

## Hạ tầng, Nhánh chưa merge & Test thủ công

- PWA Welcome splash Option A (tối giản, nối liền splash Android; thay Option B đã lên `main`): code xong và verify local ngày 2026-12-01, chưa commit. Còn commit/deploy, cài lại PWA rồi chạy W6–W8 trên Android thật (W8 chỉnh `--welcome-logo-w`, `--welcome-bar-offset` nếu lệch): `.handoff/specs/TASK-pwa-splash-minimal-001.md`, `tests/manual/pwa-welcome-splash.md`. Chưa làm: `theme-init` trong `app/layout.tsx` cũng dùng `beforeInteractive` nên chạy sau paint đầu (có thể nháy dark mode), chờ Owner quyết.

- Nhánh chưa merge còn giữ chờ review: `feat/visual-hierarchy` (`fc7bb4b`, worktree `.claude/worktrees/visual-hierarchy`). Hai ref local `[gone]` còn lại (`feat/news-security-perf`, `feat/roadmap-assistant-routing-quality`, đã xoá remote/worktree) chờ Owner chạy `git branch -D` nếu muốn xoá nốt ref local.
- Kịch bản manual test chưa chạy / cần re-run trên môi trường thật (`tests/manual/README.md`): `tests/manual/owner-memory.md` (M1–M17), `tests/manual/lesson-status.md`, và re-run N1–N10, N14 của `tests/manual/news-inbox.md` trên `/news`.
- AgentAdapter & handoff v3 (đã lên `main` @ `e1a7ce2`): còn test thủ công `tests/manual/agent-handoff.md` E4–E6, E8 và `tests/manual/agent-adapter.md` T1–T4 (T5, T6 mới một phần); chưa xác nhận step `yarn agents:sync --check` của CI chạy xanh trên `main`. Plan: `.handoff/PLAN-agent-adapter.md`.

- Theme Apple / Railway / PostHog cho roadmap/news (2026-11-27, chưa commit): còn T6 `/news` chưa test được vì `dev.db` local thiếu cột `NewsItem.slug`. Nếu `PLAN-brand-design-system-unification` Phase 1 bỏ `.roadmap-theme`, phải đổi selector trong `app/styles/{apple,railway,posthog}-theme.css` sang `:root`: `tests/manual/design-theme.md`, `docs/design-system.md` mục "Theme Apple".

## Chờ Owner quyết định

- Thống nhất Brand Concept & Semantic Design Tokens: chờ Phase 0 (wireframe 4 option rồi 2 option, Owner chọn, chốt Q2–Q5) trước khi tách `TASK-*`. Portfolio/Cris AI ngoài phạm vi; sau Phase 1 Portfolio có thể lệch màu vì còn dùng `--color-steel*`, chấp nhận tới khi mở lại phạm vi: `.handoff/PLAN-brand-design-system-unification.md`.
- Mobile Android thật, 👍/👎 ở portfolio, Visitor có thấy Lesson Status không, và dọn các giả định cũ sau ADR-0019 (sitemap/robots/JSON-LD của Lesson): `.handoff/specs/TASK-lesson-status-001.md` mục 6, `docs/adr/0019-owner-only-site-no-public-news.md`.
- Chia chương Topic (`TASK-topic-chapters-001`, `DRAFT`): chờ chốt câu hỏi mục 0 và viết ADR: `.handoff/specs/TASK-topic-chapters-001.md`.
- Abot trace cost token và đổi sang LLM rẻ nhất: chờ Owner trả lời Q-L1–Q-L5 và Q-D1–Q-D4 về cách Langfuse tính cost theo turn/session. Sau đó mới làm Phase 1 (trace đủ token, sửa G1–G3), còn đổi provider (`langchain-openai`, `qwen3.7-flash`) để sau: `docs/LANGFUSE_COST_TRACING.md`, `.handoff/PLAN-abot-cheap-llm.md` (hoãn).
- Các mục đang chờ quyết định khác (câu 3 đổi techstack, câu 7 lịch sử chat qua deploy, bật lại `FEEDBACK_ENABLED`): `.handoff/PLAN-second-brain.md`, `docs/abot-next-actions-plan.md`.

## Nội dung

- Lộ trình tổng (second brain + trợ lý cá nhân): `.handoff/PLAN-second-brain.md`.
