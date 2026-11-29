---
task_id: "TASK-android-quick-share-001"
branch: "feat/android-quick-share"
version: "3.0.0"
type: "implement"
priority: "P1"
status: "ABORTED" # 2026-11-29 Owner chọn quick share bằng PWA, app Android hoãn (PLAN-android-quick-share.md quyết định #7)
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 0

boundaries:
  allowed_to_modify:
    - "lib/auth/owner-access.ts"
    - "app/api/ingest/route.ts"
    - "middleware.ts"
    - "tests/route/news-ingest-route.test.ts"
    - "tests/route/middleware.test.ts"
    - "tests/unit/owner-access.test.ts"
    - "docs/DEPLOY_ENV.md"
    - ".env.example"
  continues_dirty: []
  read_only_references:
    - "app/api/news/cron/route.ts"
    - "lib/auth/write-access.ts"
    - "lib/rate-limit.ts"
    - "lib/news/ingest.ts"
    - "lib/news/schemas.ts"
    - "docs/adr/0019-owner-only-site-no-public-news.md"
    - ".handoff/PLAN-android-quick-share.md"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "lib/auth/write-access.ts"
    - "lib/news/**"
    - "app/(news)/**"
    - "app/manifest.ts"
    - "components/**"

deploy_steps:
  - "Tạo token ngẫu nhiên (vd `openssl rand -hex 32`), đặt `NEWS_SHARE_TOKEN` trên Vercel (Production), redeploy"

fast_gate: ["type_check", "test_focus", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  lint: "yarn lint"
  test_focus: "yarn test tests/route/news-ingest-route.test.ts tests/route/middleware.test.ts"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-android-quick-share-001"
---

# TASK: `NEWS_SHARE_TOKEN` cho `POST /api/ingest` (Phase A của quick share Android)

> **Trạng thái hiện tại** (cập nhật mỗi khi dừng): ABORTED 2026-11-29, chưa giao. Owner chọn PWA quick share thay app; chỉ mở lại nếu làm app Android.

## 1. Context & Architectural Intent

- **Goal**: App Android companion (Phase B, `.handoff/PLAN-android-quick-share.md`) gửi được URL vào News bằng `Authorization: Bearer <NEWS_SHARE_TOKEN>` mà không cần cookie session. Token chỉ có tác dụng ở `POST /api/ingest`.
- **Why**: App native không có session NextAuth. Không dùng `ADMIN_API_KEY` vì đó là master key cho mọi route ghi; token trên điện thoại cần phạm vi hẹp.
- **Dependencies**:
  - `middleware.ts` (khối `isApiRoute` / `isCronRoute`, dòng ~20-39): hiện trả 401 cho `/api/*` khi chưa có session.
  - `app/api/ingest/route.ts#POST` → `lib/auth/write-access.ts#requireWriteAccess` → `lib/news/ingest.ts#enqueueNewsUrl`.
  - Mẫu cần bắt chước: `app/api/news/cron/route.ts#hasValidCronSecret` và `#authorizeCronRequest` (Bearer, constant-time, rate limit khi sai).
  - `lib/auth/owner-access.ts#constantTimeEqual`, `#hasValidAdminKey` (helper chạy được cả Edge middleware, không dùng `crypto` của Node).
  - Flow: `FLOW_NEWS_PWA_SHARE_TARGET` (không đổi behavior).

## 2. Invariants & Rules

- Fail-closed: `NEWS_SHARE_TOKEN` trống hoặc chưa đặt thì không token nào được nhận.
- Token **chỉ** mở `POST /api/ingest`. Mọi route khác (vd `PATCH /api/news/[id]`, `GET /api/news`) vẫn 401 khi chỉ có Bearer này.
- Khi request vào bằng token: ép `origin = "share"` bất kể body gửi gì. `forceDeep` giữ theo body.
- Session Owner, `x-admin-key`, `DEV_OWNER_BYPASS` giữ nguyên behavior cũ.
- Middleware chỉ được cho qua dựa trên **sự có mặt** của header Bearer ở đúng path `/api/ingest` (giống cron); kiểm token thật làm ở route. Hoặc kiểm luôn bằng helper Edge-safe ở middleware — chọn một, ghi vào mục 5.
- Sai token: rate limit `checkRateLimit(req, { key: "news-share-auth-fail", limit: 10, windowMs: 5 * 60_000 })`, vượt ngưỡng trả 429, còn lại 401.
- Không log token.
- Ngoài phạm vi: app Android, trang `/share`, manifest, code-intel map (để `-003`).

## 3. Step-by-Step Implementation Checklist

- [ ] **Step 1**: `lib/auth/owner-access.ts` thêm `hasValidShareToken(req: Request): boolean` đọc `Authorization: Bearer …`, so với `process.env.NEWS_SHARE_TOKEN?.trim()` bằng `constantTimeEqual`, fail-closed. Thêm case vào `tests/unit/owner-access.test.ts` (đúng, sai, thiếu header, env trống, không phải `Bearer`).
- [ ] **Step 2**: `middleware.ts` cho `POST /api/ingest` có header `Authorization: Bearer` đi tiếp tới route (chưa có session vẫn qua).
- [ ] **Step 3**: `app/api/ingest/route.ts`: nếu `hasValidShareToken(req)` thì bỏ qua `requireWriteAccess` và ép `origin: "share"` sau khi parse; nếu có Bearer mà sai thì rate limit rồi 401/429; không có Bearer thì đi `requireWriteAccess` như cũ.
- [ ] **Step 4**: Test `tests/route/news-ingest-route.test.ts`: token đúng → 202 và item có origin `share` (kể cả body gửi `origin: "manual"`); token sai → 401 và không tạo item; env trống + gửi token → 401; không token → vẫn dùng `requireWriteAccess` (mock trả 401 thì 401).
- [ ] **Step 5**: Test `tests/route/middleware.test.ts`: `POST /api/ingest` có Bearer, chưa session → không bị middleware chặn; `PATCH /api/news/x` có Bearer, chưa session → 401.
- [ ] **Step 6**: `docs/DEPLOY_ENV.md` thêm dòng `NEWS_SHARE_TOKEN` ở bảng Auth (🟡, "Token cho app Android quick share, chỉ dùng ở `POST /api/ingest` qua `Authorization: Bearer`"); `.env.example` thêm biến trống nếu file có mục Auth.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [ ] `TypeCheck`: PENDING
- [ ] `Lint`: PENDING
- [ ] `Test`: PENDING
- [ ] `Intel Status`: PENDING
- [ ] `Doctor Delta`: PENDING
- [ ] `Boundary Check`: PENDING

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: `.handoff/runs/TASK-android-quick-share-001/result.json`
- **Modified Files**:
  - `...`
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng): ...
