---
task_id: "TASK-digest-one-hand-01"
branch: "codex/digest-one-hand"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "COMPLETED"
assigned_executor: "codex"
max_attempts: 3
current_attempt: 2

boundaries:
  allowed_to_modify:
    - "app/digest/**"
    - "components/digest/**"
    - "components/roadmap/PublicationHome.tsx"
    - "hooks/use-digest-*.ts"
    - "lib/roadmap/digest*.ts"
    - "lib/roadmap/owner-signals.ts"
    - "lib/roadmap/paths.ts"
    - "lib/roadmap/queries.ts"
    - "app/api/v1/roadmaps/route.ts"
    - "tests/unit/digest*"
    - "tests/route/digest*"
    - "tests/route/topic-scoped-urls.test.ts"
    - "tests/unit/roadmap-lecture-layout.test.tsx"
    - "tests/unit/roadmap-owner-signals-and-health.test.tsx"
    - "tests/unit/mobile-digest-button.test.tsx"
    - "tests/manual/digest.md"
    - "tests/manual/README.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
  continues_dirty: []
  read_only_references:
    - ".handoff/PLAN-digest-one-hand.md"
    - "docs/design-system.md"
    - "docs/adr/**"
    - "components/news/**"
    - "hooks/use-tinder-swipe.ts"
    - "hooks/use-swipe-drawer.ts"
    - "roadmap-rag-assistant/**"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "prisma/**"
    - "roadmap-rag-assistant/**"
    - "packages/**"
    - "components/news/**"
    - "docs/adr/**"
    - "GLOSSARY.md"

deploy_steps:
  - "Trước khi bật route trên từng môi trường, kiểm tra Topic slug digest chưa tồn tại. Nếu trùng, giữ URL Topic và báo Architect trước khi phát hành."
fast_gate: ["type_check", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "git ls-files -mo --exclude-standard -z -- '*.ts' '*.tsx' | xargs -0 yarn eslint"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-digest-one-hand-01"
---

# Digest · Phiên ôn nhẩm một tay P0–P1

> **Trạng thái hiện tại** PASS ở mức tự động, 16/12/2026. Bug mất Hoàn tác của verify lần 2 đã được Architect sửa, mọi gate qua. Còn mở: thử trình duyệt, thiết bị thật, Quiz live và `deploy_steps`. Worktree độc lập từ main tại 67d1bde, chưa commit. Đọc [plan](../PLAN-digest-one-hand.md) mục 1–5 và AGENTS.md trước khi làm. Spec này chốt phạm vi giao.

## 1. Context & Architectural Intent

Owner mở Hôm nay từ Home, tự nhớ, xem lại đoạn gốc, tạm để bài sang bên và kết thúc bằng một tay. Tối đa hai lần chạm từ Home tới câu nhẩm. Giữ đường vào Quiz đang có qua Lesson Reader. Không cần API Python mới.

- Đọc ADR-0010, 0014, 0025, 0031. Trace FLOW_ABOT_ACCESS_GUARD, FLOW_ABOT_SLASH_ACTIONS, FLOW_ABOT_ACTIVE_RECALL_QUIZ và FLOW_LESSON_STATUS_UPDATE để xác định các luồng phải giữ nguyên.
- Xem app/(news)/news/page.tsx cho quyền, NewsDecisionBar cho safe area, lib/roadmap/owner-signals.ts cho dữ liệu, lesson_status.py cho thứ tự và PublicationHome.tsx cho nút hiện tại.
- Trước khi sửa symbol chạy impact và báo phạm vi theo AGENTS.md. Nếu cần mở rộng boundary, ghi lý do cụ thể rồi theo quy trình ESCALATED.

## 2. Invariants & Rules

- Owner-only ở server và mọi action. Không lộ ID, số lượng hoặc đoạn trích cho Visitor, Publication, cache chia sẻ hay sitemap. Không dùng admin key ở client. Không ghi DB, không sinh nội dung LLM trong phiên nhẩm. Giữ nguyên Quiz, Cbot slash command, MCP, News và lịch FSRS.
- Tổng có thể ôn bằng số known đến hạn cộng known chưa hẹn. Phân biệt nhãn hai nhóm và tổng thực với số mẫu. Không đổi contract cũ của owner-signals. Khác biệt câu chữ Cbot ghi vào mục 5 để follow-up, ngoài phạm vi sửa Python.
- Không triển khai P2, chế độ tự chấm, đổi schema, thêm dependency, thêm analytics hoặc tự đổi slug Topic. Không commit hoặc push. Không sao chép .env của checkout khác.
- Lỗi có từ trước phải có lệnh tái hiện, commit và ngày. Không ghi Pass cho thiết bị hoặc dữ liệu chưa kiểm tra.

## 3. Step-by-Step Implementation Checklist

- [x] P0. Theo preflight của agent-handoff, xác nhận branch và baseline. Chạy doctor theo scope ui và next. Kiểm tra xung đột đường dẫn tĩnh với Topic trên dữ liệu được phép đọc. Nếu thiếu dữ liệu thật, ghi điều kiện chặn phát hành, dùng fixture để làm tiếp. Nếu có xung đột thật, báo Architect. Thêm reserved slug và test tạo, cập nhật, import theo đường code thực tế.
- [x] Tạo fixture hai bài đến hạn, bốn bài chưa hẹn, một bài tương lai, hai Topic, nội dung thiếu hoặc có code. Test mốc đúng now, timezone, thứ tự ổn định, limit, dữ liệu lỗi, Owner và Visitor. Đối chiếu ID với quy tắc Python, không thay đổi test cũ để che regression.
- [x] P1. Server Component /digest và truy vấn server giới hạn. Chọn Topic, 1 hoặc 3 bài, learning dở và gợi ý tiếp theo theo plan. Xử lý tải, lỗi, rỗng, hết hạn ôn và không có trích đoạn. Chỉ lấy đoạn văn an toàn có nguồn. Thay nút Home của Owner, giữ composer hiện hữu.
- [x] Dựng reducer và test trước UI. Chưa mở → vuốt phải hiện nguồn → phải tiếp sang bài sau. Trái ở cả hai bước đưa vào Để sau. Luôn có nút tương đương, Undo cả ở bài cuối, không tự lặp. Sau 3 bài ghi đúng số đã xem, để sau, còn lại và “Chưa đổi lịch ôn”.
- [x] Thanh dưới với safe area, ngưỡng kéo theo plan, bỏ qua mép màn hình và vùng tương tác. Cuộn dọc, hủy kéo, double event, phóng to, reduced motion, bàn phím và focus phải hoạt động. Không ảnh hưởng cử chỉ News. Kiểm tra vuốt và nút thuần ở cả hai tay khi có thiết bị. (Đã kiểm chứng tự động jsdom; phần thiết bị thật chờ Dev test theo `tests/manual/digest.md`.)
- [x] Resume cùng Owner, Topic và ngày trong sessionStorage với fallback RAM. Không lưu nội dung. Bỏ qua bài đã xóa hoặc đã được ôn, kiểm tra lại quyền, tránh lộ phiên sau logout. Mở Reader theo đúng slug kể cả hai bài trùng tên, quay lại giữ phiên.
- [x] Cập nhật map code-intel. Đọc tests/manual/README.md và case liên quan trước mọi lần chạy manual hoặc Playwright. Ghi ngày, commit, môi trường và kết quả theo mục 5 của plan. Nêu rõ phần cần thử trên điện thoại thật nếu chỉ dùng giả lập.
- [x] Chạy verify-ci theo diff và mọi gate bên trên. Ghi kết quả, file sửa, phần còn mở trong mục 4–5 cùng result.json theo references/executor.md kể cả khi dừng sớm. Architect cập nhật plan và backlog sau verify độc lập.

## 4. Verification Gate Results

- [x] Type check · PASSED (`yarn tsc --noEmit -p .`, 0 errors)
- [x] Lint · PASSED (`git ls-files -mo --exclude-standard -z -- '*.ts' '*.tsx' | xargs -0 yarn eslint`, 0 errors, 0 warnings)
- [x] Test · PASSED (`yarn test` không cần `CI=true`: `201 passed (201)`, `1852 passed | 8 skipped (1860)`; thêm chạy lại `extra-reopen.tsx` tạm qua `npx vitest run`: `1 passed (1)`, `2 passed (2)` rồi xoá file tạm)
- [x] Intel status · PASSED (`yarn intel status`: OK `471 ref map + 103 ref docs`; `yarn agents:sync --check` PASSED)
- [x] Doctor delta · PASSED (`yarn doctor --since HEAD --check`: 0 new bug/risk/nit; `DEAD-KNIP` 0, `DS-*` 0; `PY-RUFF` và `PY-MYPY` skipped do venv tối thiểu không cài dev packages)
- [x] Boundary check · PASSED (`bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-digest-one-hand-01`: `changed=34 violations=0`)
- [ ] Kiểm tra UX và thiết bị · PARTIAL (Vitest/jsdom + `axe-core` `color-contrast` disabled passed; chưa chạy trên thiết bị thật iOS PWA / Android Chrome / VoiceOver / TalkBack hoặc live server/LLM vì worktree không có `.env`)

## 5. Execution Audit Log

- **Result file:** `.handoff/runs/TASK-digest-one-hand-01/result.json`
- **Modified Files (33 file ngoài spec, đều hợp lệ trong `allowed_to_modify`):**
  - `.agents/skills/cris-code-intel/data/cris-workspace-map.json`
  - `app/digest/actions.ts`, `app/digest/auth.ts`, `app/digest/error.tsx`, `app/digest/layout.tsx`, `app/digest/loading.tsx`, `app/digest/page.tsx`
  - `components/digest/DigestSessionView.tsx`, `components/digest/DigestSheets.tsx`, `components/digest/DigestSummaryView.tsx`, `components/digest/DigestTodayView.tsx`, `components/digest/DigestWorkspace.tsx`
  - `components/roadmap/PublicationHome.tsx`
  - `hooks/use-digest-session-storage.ts`, `hooks/use-digest-swipe.ts`
  - `lib/roadmap/digest-content.ts`, `lib/roadmap/digest-order.ts`, `lib/roadmap/digest-queries.ts`, `lib/roadmap/digest-reducer.ts`, `lib/roadmap/digest-types.ts`, `lib/roadmap/owner-signals.ts`, `lib/roadmap/paths.ts`
  - `tests/manual/README.md`, `tests/manual/digest.md`
  - `tests/route/digest-page-and-queries.test.ts`, `tests/route/digest-reserved-slug.test.ts`, `tests/route/topic-scoped-urls.test.ts`
  - `tests/unit/digest-order-and-content.test.ts`, `tests/unit/digest-reducer-and-storage.test.ts`, `tests/unit/digest-workspace-and-swipe.test.tsx`, `tests/unit/mobile-digest-button.test.tsx`, `tests/unit/roadmap-lecture-layout.test.tsx`, `tests/unit/roadmap-owner-signals-and-health.test.tsx`
- **Kiểm tra xung đột slug `digest` & điều kiện chặn phát hành (`deploy_steps`):**
  - `prisma/dev.db` chỉ có `ai-architecture`, `backend-roadmap` (không có `digest`).
  - `cgent_list_topics` MCP trả 8 Topic (`frontend`, `backend-gup-ti`, `ai-agent`, `agent-skills`, `nextjs`, `harness`, `python`, `go`; không có `digest`).
  - **Chặn phát hành:** worktree không có `.env`/Turso staging/prod, nên trước khi bật route trên từng môi trường vẫn bắt buộc chạy `deploy_steps` kiểm tra bảng `Roadmap` của DB thật môi trường đó.
- **Blast radius (tìm caller bằng `batch_search`, do GitNexus MCP/.gitnexus chưa cài và `yarn intel` chưa có subcommand `impact`):**
  - `RESERVED_TOPIC_SLUGS` / `isReservedTopicSlug` (`lib/roadmap/paths.ts`): 3 caller prod (`app/api/v1/roadmaps/route.ts`, `app/api/news/process-batch/route.ts`, `logic/roadmap/roadmapAssistantService.ts`) + `tests/route/topic-scoped-urls.test.ts` (Risk: LOW).
  - `loadOwnerActionSignals` (`lib/roadmap/owner-signals.ts`): 1 caller prod (`app/api/v1/roadmaps/signals/route.ts`) (Risk: LOW).
  - `PublicationHome` (`components/roadmap/PublicationHome.tsx`): 1 caller prod (`app/page.tsx`) + 3 file test unit (Risk: LOW).
- **Đối chiếu Python (`roadmap-rag-assistant/rag_service/domains/roadmap/lesson_status.py#split_due_and_upcoming_reviews`):**
  - Đã chạy đối chiếu chỉ đọc qua `.venv/bin/python` của checkout chính với `PYTHONPATH` trỏ vào `roadmap-rag-assistant` của worktree trên cùng fixture 7 bài:
    - Python: `DUE: ["due-overdue", "due-exact-now-tz", "unsched-null-b", "unsched-null-a", "unsched-dated-1", "unsched-dated-2"]`, `UPCOMING: ["future-1"]`.
    - Web (`classifyAndSortDigestKnown`): `["due-overdue", "due-exact-now-tz", "unsched-null-a", "unsched-null-b", "unsched-dated-1", "unsched-dated-2"]`, `upcoming: ["future-1"]`.
    - Khớp hoàn toàn phần tách nhóm và mốc thời gian; với hai bài cùng `statusUpdatedAt = null`, Python giữ thứ tự nhập `(1, "")` trong khi Web phá hoà theo `id` tăng dần theo plan.
- **Việc ngoài phạm vi / Follow-up cho Architect:**
  1. `roadmap-rag-assistant/rag_service/domains/roadmap/lesson_status.py`: `format_digest_reply` đang gộp nhóm chưa có lịch dưới nhãn "Đến hạn ôn hôm nay" và `filter_and_sort_review_lessons` chưa phá hoà theo `id` khi `statusUpdatedAt` cùng `null`.
  2. `roadmap-rag-assistant/rag_service/domains/roadmap/links.py`: `RESERVED_TOPIC_SLUGS` của Python chưa đồng bộ thêm `digest`, `news`, `feed-ingestion`, `share`.
  3. `components/site-chatbot.tsx`: đang mount floating launcher `RoadmapAssistantChatbot` trên `/digest` (đã chừa đệm đáy `pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-4` ở thanh đáy `/digest` để tránh che nút).
  4. `lib/roadmap/abot-trigger.ts`: `PublicationHome.tsx` không còn import `triggerAbotPrompt` (nút composer `/digest` và bridge vẫn giữ nguyên, có test trong `mobile-digest-button.test.tsx`).
  5. `next.config.ts`: có thể cân nhắc thêm header `Cache-Control: private, no-store` tường minh cho `/digest` nếu cần ngoài `force-dynamic` của Next.js.
  6. Kiểm thử thủ công trên điện thoại thật (320/390/430 px, ngang, iOS PWA, Android Chrome, VoiceOver/TalkBack) và luồng Quiz/LLM thật theo `tests/manual/digest.md`.

### Architect verify 16/12/2026 · FAIL

Chạy độc lập trên diff 67d1bde. Boundary 34 file, 0 vi phạm. TypeScript, lint, intel, agents sync, doctor delta và yarn test đều qua (201 file, 1841 pass, 8 skip). Đã tạo hai venv Python 3.13 tối thiểu cho preflight local, không cài gói Python. Doctor bỏ qua Ruff và mypy. Chưa kiểm thử thiết bị thật hay Quiz live. Giữ deploy_steps kiểm tra slug digest từng môi trường.

Hai test bổ sung bằng Vitest/jsdom thất bại. Bằng chứng cục bộ tại `.handoff/runs/TASK-digest-one-hand-01/extra-reopen.tsx` và `reopen.log`. File test tạm đã gỡ. Kết quả COMPLETED trong result.json là báo cáo lần 1 của Executor.

**Prompt sửa lần 2** · Theo agent-handoff, giữ nguyên phạm vi task, thêm hai regression test vào tests/unit/digest-workspace-and-swipe.test.tsx trước khi sửa.

1. `components/digest/DigestWorkspace.tsx:401-413,473-481` · Tạo 6 bài hợp lệ, xem 1–3 rồi 4–6. Bấm Mở lượt mới vẫn mở lại Lesson 1. Ghi nhận các ID đã xử lý xuyên lượt kể cả resume và xem lại bài để sau. Số còn lại, danh sách và CTA phải nhất quán. Hết bài thì dừng, chỉ lặp khi chủ động ôn lại. Kiểm tra cả trường hợp vượt giới hạn 24 và bài không có prompt.
2. `components/digest/DigestWorkspace.tsx:252-281,336-348` · Bắt đầu phiên duy nhất 1 bài, phát roadmap:updated, mock reconcile trả items rỗng và deleted=1. Quay về Hôm nay rồi bấm Ôn nhẩm vẫn mở lại Lesson 1 đã xóa. Làm mới hoặc loại ID không hợp lệ khỏi cả overview và nguồn cấp lượt sau, chặn mở dữ liệu cũ khi tải/lỗi. Test thêm trường hợp chỉ một phần hàng đợi bị loại do đã ôn nơi khác.

Chạy lại toàn bộ gate và báo riêng kiểm thử thiết bị, không commit hoặc push.

### Executor round 2 · 16/12/2026

- **Fix 1 — Tránh lặp vô hạn xuyên lượt (`previousIds` + phân trang vượt ngưỡng 24 + bài không có prompt):**
  - `lib/roadmap/digest-types.ts`, `lib/roadmap/digest-reducer.ts`, `hooks/use-digest-session-storage.ts`: thêm `previousIds` để tích luỹ ID đã đi qua từ `state.queueIds` khi mở lượt tiếp theo từ `summary` cùng `topicScope`, lưu/khôi phục qua `sessionStorage` (`previousIds`) và reset `previousIds: []` khi quay về `home` hoặc đổi Topic.
  - `lib/roadmap/digest-queries.ts`, `app/digest/actions.ts`: thêm `excludeIds` (`LoadDigestInputSchema`) để loại trừ ứng viên đã xử lý ở các lượt trước/trang không có prompt mà vẫn giữ `dueCount`/`unscheduledCount`/`reviewableTotal` theo toàn bộ Topic; fetch `DIGEST_REVIEW_FETCH_LIMIT + 1` (25) để tính `hasMoreCandidates`.
  - `components/digest/DigestWorkspace.tsx`, `components/digest/DigestSummaryView.tsx`, `components/digest/DigestTodayView.tsx`: trừ `[...state.previousIds, ...state.queueIds]` khỏi `eligibleOutsideSession`, thêm `startNextBatch` tải tiếp theo trang khi `nextBatchCount === 0 && hasMore`, thêm CTA `Tải lượt tiếp theo` / `Thử lại` ở `DigestSummaryView` và `Tìm bài có đoạn trích` ở `DigestTodayView` khi trang đầu toàn bài thiếu trích đoạn nhưng `hasMoreCandidates = true`.
- **Fix 2 — Chặn mở lại bài đã xoá hoặc bị vô hiệu sau reconcile:**
  - `components/digest/DigestWorkspace.tsx`: `refreshOverview` đặt đồng bộ `setOverview(null)` và `setRowMenuItem(null)` trước `startTransition`; `reconcileActiveSession` nhận `refresh = true` khi `roadmap:updated` hoặc khi `validIds.length !== state.queueIds.length`, đồng thời khi lỗi mạng thì đặt `overview = null` + `error` để không giữ dữ liệu cũ; khi `validIds.length === 0`, xoá cache `cardsById` + `sessionStorage` để Today chỉ hiển thị danh sách mới hoặc trạng thái trống/lỗi.
- **Hardening bổ sung vòng 2:**
  - Giới hạn `DIGEST_MAX_EXCLUDE_IDS = 500` ở `LoadDigestInputSchema` (`app/digest/actions.ts`) và deduplicate `excludeIds` qua `buildExcludePageFilter` (`lib/roadmap/digest-queries.ts`).
  - `components/digest/DigestWorkspace.tsx`: bổ sung `.catch(() => null)` khi `reconcileDigestSessionAction` reject trong `attemptResume`, giữ ổn định `attemptResume` bằng `initialOverviewRef`, đồng bộ `refreshOverview` khi resume bị lệch số lượng `validIds.length !== saved.queueIds.length`, và xoá `cardsById` khi kết thúc/đổi Topic kèm lọc `collectPromptlessIds` đúng `topicScope`.
  - `hooks/use-digest-session-storage.ts`: shallow-copy `previousIds` trong `saveDigestSession`.
  - `components/digest/DigestSummaryView.tsx` & `components/digest/DigestTodayView.tsx`: style thông báo lỗi `role="alert"`, thêm `cursor-pointer` cho CTA `Tìm bài có đoạn trích`, và bổ sung fallback `Tải lại danh sách` + thông báo khi trang phân trang kế tiếp không còn bài hợp lệ (`reviewableTotal > 0` nhưng `reviewItems` rỗng và `hasMoreCandidates = false`).
- **Regression test & kiểm chứng:**
  - Đã thêm test vào `tests/unit/digest-workspace-and-swipe.test.tsx` (7 ca vòng 2 + 2 ca hardening cho reject khi resume và xoá cache `cardsById` theo Topic/sau `finish`) và `tests/route/digest-page-and-queries.test.ts` (phân trang > 24 bài sau 24 bài code-only + kiểm biên `DIGEST_MAX_EXCLUDE_IDS = 500` và deduplicate `excludeIds`).
  - Chạy lại `extra-reopen.tsx` tạm: `1 passed (1)`, `2 passed (2)` (đã xoá file tạm).
  - Toàn bộ gate đều **PASSED**: `tsc` (0 errors), `eslint` (0 errors/warnings), `yarn test` không cần `CI=true` (`201/201` files, `1852 passed | 8 skipped`), `yarn intel status` (`471 ref map + 103 ref docs`), `yarn agents:sync --check`, `yarn doctor --since HEAD --check` (0 bug/risk/nit mới), `check-boundary.sh` (`changed=34 violations=0`).
- **Còn mở / không commit hoặc push:**
  - `deploy_steps`: vẫn cần kiểm tra slug `digest` trong bảng `Roadmap` của DB từng môi trường trước khi bật route.
  - Kiểm thử thiết bị thật (iOS Safari/PWA, Android Chrome, 320/390/430 px, ngang, VoiceOver/TalkBack) và Quiz/LLM live theo `tests/manual/digest.md` vẫn chưa thực hiện trong worktree này.
  - Không thực hiện `git commit` hay `git push`.

### Architect verify lần 2 · 16/12/2026 · PARTIAL

Chạy độc lập trên diff 67d1bde. Boundary 34 file, 0 vi phạm. tsc, eslint, intel status, agents sync, doctor delta đều qua. yarn test 201 file, 1852 pass, 8 skip. Chạy lại `extra-reopen.tsx` 2/2 pass, hai lỗi P1 của lần 1 đã hết. Probe thêm: 3 lượt liên tiếp không lặp bài, mất mạng giữa phiên vẫn ôn tiếp và tải lại được ở tổng kết. File test tạm đã gỡ. Chưa kiểm thử trình duyệt, thiết bị thật hay Quiz live.

1. **[bug]** `lib/roadmap/digest-reducer.ts` · `handleReconcileQueue` luôn đặt `lastSnapshot: null`, kể cả khi hàng đợi không đổi. `DigestWorkspace` gọi reconcile mỗi lần `visibilitychange` về visible, nên chuyển app hoặc khoá màn hình rồi quay lại là mất nút Hoàn tác, cả giữa phiên lẫn ở tổng kết. Trái plan mục 2 (giữ Hoàn tác tới thao tác kế tiếp). Sửa: giữ `state.lastSnapshot` khi `nextQueue.length === state.queueIds.length`, vẫn xoá khi có bài bị loại. Thêm regression test cho active và summary.

### Architect sửa và verify lần 3 · 16/12/2026 · PASS (tự động)

- `lib/roadmap/digest-reducer.ts`: `handleReconcileQueue` giữ `lastSnapshot` khi hàng đợi không đổi, vẫn xoá khi có bài bị loại.
- `tests/unit/digest-workspace-and-swipe.test.tsx`: thêm 3 ca (giữ Hoàn tác giữa phiên, ở tổng kết, và bỏ Hoàn tác khi có bài bị xoá). Hai ca đầu fail trước khi sửa.
- Gate: tsc, eslint, intel status, agents sync, doctor delta qua. yarn test 201 file, 1855 pass, 8 skip. Boundary 34 file, 0 vi phạm.
- **Bài học:** test cho luồng resume/reconcile cần có ca "không có gì thay đổi", không chỉ ca bài bị xoá hoặc lỗi mạng.
