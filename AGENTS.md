# crisne-website — Agent instructions

File dùng chung cho mọi coding agent (Claude Code, Codex, Antigravity). Phần chỉ Claude Code có nằm trong `CLAUDE.md`.

**Stack:** JavaScript/TypeScript · Next.js + React + Tailwind · service Python `roadmap-rag-assistant/` và `news-ingest-worker/` (FastAPI)

**Runtime:** Node 22 (`.nvmrc`), Python 3.13 (`.python-version` trong từng service), khớp với CI.

## ✅ Commands (CI chạy đúng các lệnh này)

- Typecheck: `yarn tsc --noEmit -p .`
- Lint / test: `yarn lint` · `yarn test`
- Schema và index: `yarn test:schema-sql --check` · `yarn check:knowledge-index`
- Config agent: `yarn agents:sync --check` (sinh lại bằng `yarn agents:sync`)
- Preflight môi trường & trạng thái phiên: `yarn preflight` (thêm `--full` để kiểm config, index, schema, map)
- Doctor (ratchet, fail khi có finding mới bị chặn gồm bug, risk và nit trong `BLOCKING_NITS`, hoặc có check bị crash): `yarn doctor --check` (ghi lại baseline bằng `yarn doctor --update-baseline`)
- Python (`cd roadmap-rag-assistant`): `.venv/bin/python -m pytest -q` · `.venv/bin/python -m evals validate` · `.venv/bin/python -m evals router-check` · `.venv/bin/python -m evals.router.holdout` · `.venv/bin/python -m evals.router.confuse`
- Python (`cd news-ingest-worker`): `.venv/bin/python -m pytest -q`

## 📚 Skills

Skill dự án nằm thật ở `.agents/skills/` (Claude Code, Codex, Antigravity đều tự đọc description từ đây). `.claude/skills/<x>` chỉ là symlink trỏ sang đó. Phần dưới chỉ ghi rule mà description không nói:

- **`cris-how-to-sync`:** bắt buộc dùng trước khi lập plan, review thiết kế hoặc đưa target mới vào repo.
- **`cris-code-intel`:** impact và route map dùng GitNexus, trừ route FastAPI và `/api/roadmap-assistant/*` (GitNexus không thấy consumer, risk không đáng tin): dùng `yarn intel trace FLOW_ABOT_*`. CLI `yarn intel <lệnh>`, bản đồ chi tiết `docs/code-intel/CRIS_WORKSPACE_MAP.md`.
- **`design-doc-mermaid`:** chỉ dùng cho sơ đồ commit trong file `.md` của repo; quy ước repo nằm đầu `SKILL.md`. Nguồn: [SpillwaveSolutions/design-doc-mermaid](https://github.com/SpillwaveSolutions/design-doc-mermaid) (MIT).
- **`verify-ci`:** dùng sau khi sửa code; subagent `verifier` của Claude Code chạy skill này.
- **`cris-doctor`:** chỉ đọc, CLI `yarn doctor`. Chạy `--scope <vùng>` trước khi lập plan cho vùng đó. Sửa xong finding thì chạy `--update-baseline` và commit `.handoff/doctor/baseline.json` cùng thay đổi.
- **`sonar-clean-code`:** chuẩn Sonar Clean Code Concept (Consistent, Intentional, Adaptable, Responsible) kết hợp AST (`eslint-plugin-sonarjs` + `ruff` Sonar rules) và audit ngữ nghĩa để detect và refactor theo batch nhỏ, giữ nguyên behavior và ranh giới `AGENTS.md`.
- **UI skills (`baseline-ui`, `improve-ui`, `fixing-accessibility`, `fixing-motion-performance`, `fixing-metadata`, `create-design-md`):** nguồn [ibelick/ui-skills](https://github.com/ibelick/ui-skills) (MIT), cập nhật bằng `npx skills update`. Rule của repo và `docs/design-system.md` thắng khi mâu thuẫn:
  - `baseline-ui`: animation JS dùng thư viện repo đang chọn (`.handoff/PLAN-brand-design-system-unification.md` giữ `framer-motion`, bỏ `motion`), không theo rule `motion/react`. Tracking, gradient, shadow của theme roadmap/news (`app/styles/*-theme.css`) theo file nguồn của theme, không bị coi là vi phạm.
  - `improve-ui`: ghi plan vào `.handoff/` theo quy ước handoff, không tạo `design-plans/` ở gốc repo.
  - `create-design-md`: lệnh `npx @google/design.md` tải package từ npm, hỏi user trước khi chạy.
- **`gemini-frontend-design`:** nguồn [google-gemini/demolab](https://github.com/google-gemini/demolab) (Apache-2.0), cập nhật bằng `npx skills update` (chỉ Antigravity nạp; Claude Code loại trừ qua `.agents/adapter/skills.json`). Rule của repo và `docs/design-system.md` thắng khi mâu thuẫn:
  - Token, typography, button & icon: giữ hệ token ở `app/styles/globals.css` và `app/styles/*-theme.css`, dùng `<Button>` và `lucide-react`, tuân thủ `DS-*` của `cris-doctor`; không tự tạo palette, font pairing mới hay arbitrary Tailwind class khi sửa/mở rộng UI hiện có (trừ trang demo tách độc lập theo yêu cầu rõ của user).
  - Animation & imagery: JS animation giữ `framer-motion`; không tự tạo ảnh trang trí vào `public/` cho các view vận hành (Abot, dashboard, reader) nếu không được yêu cầu.
  - Trang nội dung (`/news`, bài học): giữ quy tắc mở thẳng vào nội dung (không thêm marketing hero banner) và tránh eyebrow/chip trang trí thừa, vẫn giữ semantic status/provenance badge theo `docs/design-system.md`.

## 🤖 Config agent (MCP, subagent, hook)

Sửa ở `.agents/adapter/`, rồi chạy `yarn agents:sync`. Không sửa file do sync sinh ra: `.mcp.json`, `.agents/mcp_config.json`, `.agents/hooks.json`, `.claude/agents/*.md` (hook chặn), `.claude/settings.json` mục `hooks` (hook không chặn, chỉ CI `--check` bắt). Chi tiết: `.agents/adapter/README.md`.

## 🧪 Manual Test Results

- Trước khi test thủ công hay chạy Playwright cho một tính năng: đọc `tests/manual/README.md` và kịch bản liên quan. Case `Pass` mà code liên quan chưa đổi kể từ commit của lần chạy thì không chạy lại.
- Sau mỗi lần chạy: ghi kết quả vào kịch bản (ngày, commit, môi trường), theo quy ước trong `tests/manual/README.md`.

## 🏁 Trước khi kết thúc phiên

- Chạy `verify-ci` theo scope file đã đổi. Còn fail thì ghi lỗi vào spec hoặc `.handoff/BACKLOG.md`, không báo xong.
- Việc còn mở ghi vào `.handoff/BACKLOG.md`, không chỉ để trong memory riêng của agent (agent khác không đọc được). Spec và `PLAN-*` đổi `status` đúng thực tế.
- Không để lại code debug, file tạm hay backup ở gốc repo. Artifact chạy (`.handoff/runs/`, log) không commit.
- Đã chạy test thủ công thì ghi kết quả theo mục trên.

## 🛡️ Safety rules

- **NEVER** run `git clean -fd` or `git reset --hard` without checking `git log` and verifying commits exist.
- **NEVER** delete untracked files or folders blindly. Always backup or stash before bulk edits.

## 🌿 Git branches

- Nhánh làm việc (`feat/*`, `fix/*`, `chore/*`, `docs/*`, ...) sau khi đã merge vào `main` (và `main` đã push lên `origin`, hoặc PR vào `main` đã merge) thì xoá ngay cả local lẫn remote, tránh nhánh rác và conflict về sau.
- Kiểm tra trước khi xoá: local nằm trong `git branch --merged main` và xoá bằng `git branch -d <branch>` (không dùng `-D`).
- Remote: nếu `origin/<branch>` đã nằm trong `origin/main` (`git branch -r --merged origin/main`), tự chạy luôn `git push origin --delete <branch>` rồi `git fetch --prune` không cần hỏi lại; chỉ hỏi user khi `origin/<branch>` còn commit chưa có trên `origin/main` (ví dụ squash merge hoặc lệch remote).
- Không xoá nhánh đang checkout, nhánh đang có worktree, hoặc `main`.

## 📐 Conventions

Chỉ ghi quy ước riêng của repo. Quy ước chung của Next.js/React/Tailwind và những gì ESLint đã bắt thì không ghi lại ở đây.

- Don't import server-only code in client components
- Không hardcode secret, API key, token, password trong code
- Inline style chỉ dùng cho giá trị tính lúc runtime; còn lại dùng Tailwind
- UI mới theo `docs/design-system.md`: màu qua token, không cỡ chữ/spacing/z-index tuỳ ý, nút dùng `<Button>`, icon chỉ `lucide-react`
- Code mới không fetch data trong useEffect; dùng server action hoặc Server Component
- Naming props/biến theo đúng single component/func, không gắn use-case (sai: isChatLoading, đúng: isLoading)
- Giá trị optional khi hiển thị phải qua hàm format tương ứng (formatString, formatDateTime, ...)

<!-- gitnexus:start -->

# GitNexus — Code Intelligence

This project is indexed by GitNexus as **crisne-website**. GitNexus builds a call graph and execution flows of the codebase; use it to understand code, assess impact, and navigate safely.

> **Setup:** GitNexus cần Node ≥ 22.18 (dự án pin Node 22 ở `.nvmrc`; bản 22 cũ hơn 22.18 thì chưa chạy được GitNexus). Index nằm ở `.gitnexus/` (đã gitignore). Khi index cũ, chạy lại **luôn kèm cờ** `gitnexus analyze --skip-agents-md`; thiếu cờ thì GitNexus chèn lại block này vào cả `AGENTS.md` lẫn `CLAUDE.md`. Đường dẫn cài đặt riêng từng máy để trong `CLAUDE.local.md`. Giấy phép của GitNexus là PolyForm Noncommercial.

- **Trước khi sửa function/class/method:** chạy impact analysis, báo blast radius (direct callers, affected processes, risk level). Có tool GitNexus (MCP `gitnexus_*`) trong phiên thì dùng nó; không có thì dùng `yarn intel impact <symbol>` và nói rõ kết quả lấy từ dataset `cris-code-intel`, không phải GitNexus.
- Risk HIGH hoặc CRITICAL: cảnh báo user trước khi sửa, không được bỏ qua.
- Trước khi commit: kiểm tra diff chỉ chạm các symbol và luồng dự kiến (`gitnexus_detect_changes()` nếu có).
- Đổi tên symbol: không find-and-replace; dùng GitNexus rename nếu có, không có thì hỏi user.
- Cách dùng chi tiết nằm trong các skill `gitnexus-*`.

<!-- gitnexus:end -->

## 📖 Core docs — Glossary & ADR

Nguồn sự thật về ngôn ngữ domain và quyết định kiến trúc. Index: `docs/README.md`.

- Trước khi đặt tên hoặc thiết kế: đọc `GLOSSARY.md`, dùng đúng thuật ngữ, tránh các từ trong `_Avoid_`.
- Tên trong `_Also_` là đồng nghĩa hợp lệ, không bắt lỗi khi dùng. Code mới đặt theo tên đang có trong code (ví dụ `RoadmapItem`, `roadmap`), không theo tên chính của glossary (ADR-0007).
- Không đi ngược một ADR trong `docs/adr/` khi chưa hỏi user. ADR ưu tiên hơn plan/context cũ trong `docs/`.
- Chỉ ghi `GLOSSARY.md` và `docs/adr/` trong buổi `/grill-with-docs` hoặc khi user yêu cầu, kể cả khi skill `domain-modeling` tự kích hoạt.
- Thuật ngữ giữ tiếng Anh như tên trong code, định nghĩa viết tiếng Việt. Glossary không chứa chi tiết implementation.
- ADR đã chốt thì không sửa nội dung: viết ADR mới, đổi ADR cũ sang `superseded by ADR-NNNN`.
- Repo public: không ghi email, key, token, URL nội bộ vào core docs.

## 🎯 Phạm vi hiện tại

- Từ 2026-11-09 chỉ tập trung vào Abot (Roadmap Assistant, `roadmap-rag-assistant/`). Cris AI (`/portfolio`, `hooks/use-floating-chat.ts`, `components/floating-bot/**`) tạm ngoài phạm vi: không đưa vào plan, review, test hay đề xuất cho tới khi Abot hoàn thiện.
- Từ 2026-11-23, Knowledge Acquisition (đưa News Item vào Lesson kèm Provenance, nối kết quả vào Abot) thuộc phạm vi Abot: Phase 1 và Phase 3 của `.handoff/PLAN-knowledge-acquisition.md`. Phase 2 (nhiều loại nguồn, tách job worker) hoãn tới khi Phase 1 được dùng thật.
- Vẫn giữ nguyên luồng 👍/👎 hiện có của Cris AI. Khi sửa code dùng chung (`app/api/chat/feedback/route.ts`, `lib/ai/langfuse.ts`) thì không được đổi behavior của luồng này.

## 📌 Việc đang mở

Không ghi ở đây. Chỉ mục: `.handoff/BACKLOG.md`.
