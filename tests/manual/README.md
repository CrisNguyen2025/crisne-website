# Test thủ công (Playwright MCP)

Thư mục này lưu các kịch bản test thủ công **cùng kết quả đã chạy**. Agent ở thread khác cứ đọc kết quả ở đây là đủ, không cần đoán hay chạy lại.

## Quy tắc cho agent

1. **Đọc trước khi test.** Trước khi test một tính năng, tìm kịch bản của nó ở đây và đọc phần "Ghi kết quả".
2. **Chỉ chạy lại khi cần.** Chỉ chạy lại một case khi:
   - case đó đang `Fail` hoặc `Chưa chạy`, hoặc
   - code liên quan đã đổi sau commit của lần chạy (`git log <commit>..HEAD -- <file>`), hoặc
   - user yêu cầu.

   Case `Pass` mà code liên quan chưa đổi thì coi như vẫn đúng.
3. **Ghi lại sau mỗi lần chạy.** Thêm một khối "Lần chạy" mới (ngày, commit, môi trường, LLM), cập nhật bảng kết quả và danh sách lỗi. Không xoá lần chạy cũ, chỉ ghi chú là đã được thay thế.
4. **Lỗi đã sửa thì ghi rõ.** Ghi commit sửa và tên unit test khoá lỗi, ví dụ `Đã sửa ở abc123, test: tests/test_x.py::test_y`.
5. **Kết luận phải có bằng chứng.** Câu trả lời của Abot có thể sai, ví dụ D5: Abot báo "đã xoá" nhưng không xoá gì. Mọi kết luận về dữ liệu phải kiểm tra bằng API (`GET /api/v1/roadmaps/<slug>`) hoặc log `[turn]` của RAG service (có `tools=[...]`).

## Trạng thái case

| Trạng thái | Nghĩa |
|---|---|
| `Pass` | Đúng kỳ vọng, đã kiểm tra dữ liệu. |
| `Fail` | Sai, có lỗi đánh số trong "Lỗi tìm thấy". |
| `Không test được` | Bị chặn bởi giới hạn môi trường hoặc UI, ghi rõ lý do. |
| `Chưa chạy` | Chưa thực hiện. |

## Kịch bản

| File | Phạm vi | Lần chạy gần nhất | Kết quả |
|---|---|---|---|
| [assistant-sections.md](assistant-sections.md) | Section (mục) qua Abot, ADR-0009 | 2026-11-04 @ `0734cc0` | 7 lỗi, xem file |
| [assistant-topic-grounding-tooling.md](assistant-topic-grounding-tooling.md) | Grounding và tooling ở mức topic, kèm eval tự động | 2026-11-05 @ `1b7eaab` | Eval pass; case chat pass; 1 lỗi nhỏ (lỗi 9) |
| [rag-index-sync.md](rag-index-sync.md) | Đồng bộ dữ liệu roadmap ↔ index RAG, kiểm tra /health, thêm/xoá bài và Lesson Status | 2026-11-24 (chưa commit, trên `fd46546`) | Case 6, 7, 8 Pass (case 7 pass ở lần 2, sau khi sửa lỗi 1); case 9 không test được local; case 1–5 chưa chạy |
| [seed-import.md](seed-import.md) | Nhập bài seed vào topic AI Architecture (`target`) | 2026-11-05 (local & Turso dry-run) | Local pass; dry-run Turso pass; chờ Owner apply |
| [design-theme.md](design-theme.md) | Theme Default / Apple / Railway / PostHog cho roadmap và news (nút Tùy chọn) | 2026-11-27 (chưa commit, trên `2b3e3cd`) | T1–T5, T7, T8 Pass; T6 `/news` không test được local |
| [lesson-status.md](lesson-status.md) | Đọc và đổi Lesson Status (ADR-0010, Step 6) | Chưa chạy | Kịch bản mới |
| [dead-code-cleanup.md](dead-code-cleanup.md) | Dọn dẹp dead code, chip chat, sitemap, topic resolution, và xóa route thừa (TASK-dead-code-cleanup-001) | 2026-11-06 @ `a2828a5` | 5/5 Pass |
| [abot-stream-snippets.md](abot-stream-snippets.md) | Stream thẻ gợi ý (snippet) & cuộn bám đáy êm ái (TASK-abot-stream-snippets-001) | 2026-11-06 | 6/6 Pass |
| [triage-removal.md](triage-removal.md) | Xoá Knowledge Triage & Feedback Roadmap Assistant (TASK-triage-removal-001) | 2026-11-09 | 5/5 Pass |
| [agent-handoff.md](agent-handoff.md) | Handoff v3 Claude ↔ Antigravity: baseline, check-boundary, wait-result, result.json | 2026-11-09 @ `5a75dce` | S1–S7, E1, E2, E3, E7 Pass; E4–E6, E8 chưa chạy |
| [agent-adapter.md](agent-adapter.md) | AgentAdapter: MCP, skill, subagent, hook giữa Claude Code và Antigravity | 2026-11-09 @ `e1a7ce2` | T7, T8, T9 Pass; T5, T6 một phần; T1–T4 chưa chạy |
| [news-inbox.md](news-inbox.md) | Feed Ingestion hộp chờ xử lý (A+B) ở `/news` (ADR-0019, `/feed-ingestion` redirect sang) và luồng thêm link TikTok (TASK-news-inbox-ui-001, TASK-owner-only-news-001) | 2026-12-16 @ `c8849cb` (chưa commit) | N36 Pass. Ngày 15/12 N17 và N30–N35 Pass trên Chrome với SQLite mẫu, desktop 1280×800 và mobile 390×844. Chưa gọi LLM thật. Các case khác giữ kết quả cũ. |
| [abot-context-panel.md](abot-context-panel.md) | Mục Context trong menu ⋮ của Abot, concept hội thoại như Claude Code (TASK-abot-context-panel-001) | 2026-11-14 (lần 2) | C1–C7 Pass; C8 chỉ có test tự động |
| [topic-scoped-urls.md](topic-scoped-urls.md) | URL theo Topic `/[topicSlug]/[lessonSlug]#[headingSlug]`, redirect URL cũ (ADR-0014) | 2026-11-19 (chưa commit, trên `5baadeb`) | U1–U9 Pass |
| [owner-memory.md](owner-memory.md) | Owner Memory xuyên Thread, cache invalidate, nối tiếp Thread & cách ly Visitor (ADR-0015) | Chưa chạy | Kịch bản mới (M1–M9) |
| [knowledge-provenance.md](knowledge-provenance.md) | Đưa News Item vào Lesson kèm Provenance, chip nguồn trên trang Lesson (ADR-0017, TASK-knowledge-provenance-001..003) | 2026-11-23 (chưa commit, trên `ce7564a`) | P1–P10 Pass |
| [publication.md](publication.md) | Publication: link unlisted `/p/<token>` cho News Item, Publish / Copy link / Thu hồi trong Reader (ADR-0022, `.handoff/PLAN-publication.md`) | 2026-12-01 (chưa commit, trên `ef00547`) | PB1 (một phần), PB3–PB5, PB9 Pass; PB2, PB6–PB8, PB10–PB11 chưa chạy |
| [global-search.md](global-search.md) | Global Search / Command Palette (`Cmd+K`) tìm Topic, Lesson kèm `#anchor`, NewsItem (Owner-only) | Chưa chạy | Kịch bản mới (S1–S6) |
| [abot-add-context.md](abot-add-context.md) | Nút `+ Add Context` (`Actions` Slash `/quiz -> Topic` & `Gmail Connector`, `ADR-0021`) | 2026-11-27 (test tự động) | AC-1..AC-3, AC-5..AC-6 tự động Pass; AC-4 (Google OAuth thật) chưa chạy |
| [pwa-welcome-splash.md](pwa-welcome-splash.md) | PWA Welcome splash: logo bay về header `/news`, fallback fade, Reduce motion (TASK-pwa-splash-flight-001) | 2026-11-29 (chưa commit, trên `46db8fe`) | W1–W5 Pass; W6, W7 cần Android thật |
| [abot-generation-thinking.md](abot-generation-thinking.md) | Reasoning của model khi soạn câu trả lời, stream `event: thinking`, Owner-only | 2026-12-02 (chưa commit, trên `7c4d9b1`) | G1, G3 Pass; G2 chỉ test tự động; G4 không test được |
| [lesson-docs-layout.md](lesson-docs-layout.md) | Bố cục docs cho Lesson reader (phương án A): thanh trên, menu trái chữ + mục lục inline, cột đọc 720px, Abot sidebar <1366px | Chưa chạy | Kịch bản mới (L1–L8) |
| [lesson-mermaid.md](lesson-mermaid.md) | Sơ đồ Mermaid trong Lesson reader và Publication, sample ở Topic Python | 2026-12-18 lần 2 (chưa commit, trên `1bc8754`) | MD1–MD8 Pass (MD7 sau khi sửa lỗi 1) |
| [lesson-content-viewer.md](lesson-content-viewer.md) | Xem bảng và sơ đồ toàn màn hình trong Lesson: xoay ngang, zoom, ghim tiêu đề | 2026-12-18 (chưa commit, trên `13a9264`) | CV1–CV5, CV7 Pass; CV6 Pass một phần; CV8, CV9 cần máy thật; CV10 chưa chạy |
| [digest.md](digest.md) | Trang `/digest` Hôm nay & phiên ôn nhẩm một tay P0–P1 (`TASK-digest-one-hand-01`) | 2026-12-16 @ `67d1bde` (chưa commit) | Tự động jsdom/route/axe-core Pass; thiết bị thật (iOS/Android/VoiceOver) & Quiz live chưa chạy |

## Cách chạy (đã kiểm chứng)

- **Server:** `yarn dev` (3334) và `yarn rag:dev` (8000). Owner nhờ `DEV_OWNER_BYPASS=true` trong `.env.local` (chỉ có tác dụng với `next dev`), không cần đăng nhập Google.
- **DB:** đang là **Turso thật**. Chỉ dùng topic test riêng và xoá chúng sau khi chạy. Tên topic test **không** được chứa chữ "Section" hay "mục", vì Abot hiểu nhầm (lỗi 2 của assistant-sections). Nên dùng `QA Sandbox`.
- **Chat:** bấm nút "Mở Abot". Khung nhập Unified 2-Row Card có `<textarea>` placeholder `Hỏi Abot…` ở hàng trên (hỗ trợ nhiều dòng qua `Shift+Enter`), hàng dưới gồm nút `+` (`Thêm ngữ cảnh`) / chip bên trái và nút gửi bên phải.
- **Preview:** câu xác nhận hiện là "Xác nhận thực hiện" (helper cũ còn dò "Đang chờ bạn xác nhận").
- **Chờ trả lời:** dùng [helpers/abot-send.js](helpers/abot-send.js), helper này đợi đến khi chữ trên trang ngừng thay đổi. Đừng chờ `response.finished()` của `/chat/stream`, vì nó không bao giờ kết thúc và làm Playwright treo.
- **Thêm bài nền nhanh:** gọi thẳng API, không qua chat:
  `curl -X POST localhost:3334/api/v1/roadmaps/items -H 'Content-Type: application/json' -d '{"roadmapSlug":"qa-sandbox","title":"X","section":"RAG"}'`
- **Log định tuyến:** output của `yarn rag:dev`, các dòng `[turn] … intent=… rule=… tools=[…]`.

## Quan hệ với test tự động

Mỗi lỗi tìm được ở đây khi sửa phải kèm một test tự động:
- logic Python thì dùng pytest trong `roadmap-rag-assistant/tests`,
- API hoặc lib Next.js thì dùng vitest,
- lỗi chỉ thấy trên UI thì dùng `tests/e2e`.

Ghi tên test đó vào kịch bản.
