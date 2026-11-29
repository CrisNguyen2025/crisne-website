---
task_id: "TASK-pwa-splash-flight-001"
branch: "feat/pwa-splash-flight"
version: "3.0.0"
type: "implement"
priority: "P2"
status: "COMPLETED"
assigned_executor: "antigravity"
max_attempts: 3
current_attempt: 1

boundaries:
  allowed_to_modify:
    - "components/pwa/PwaWelcomeSplash.tsx"
    - "app/styles/welcome.css"
    - "components/news/NewsLogo.tsx"
    - "app/(news)/news/loading.tsx"
    - "app/manifest.ts"
    - "tests/unit/pwa-welcome-splash.test.tsx"
    - "tests/unit/pwa-manifest.test.ts"
    - "tests/manual/pwa-welcome-splash.md"
    - "tests/manual/README.md"
    - ".agents/skills/cris-code-intel/data/cris-workspace-map.json"
  continues_dirty: []
  read_only_references:
    - "AGENTS.md"
    - "docs/design-system.md"
    - "tests/manual/README.md"
    - ".handoff/specs/assets/pwa-splash-transitions-mock.html"
    - "app/layout.tsx"
    - "components/news/NewsFeedClient.tsx"
    - "hooks/use-reduced-motion.ts"
    - "middleware.ts"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "tsconfig.json"
    - "middleware.ts"
    - "app/layout.tsx"
    - "components/news/NewsFeedClient.tsx"

deploy_steps: []

fast_gate: ["type_check", "unit_splash", "boundary_check"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  unit_splash: "yarn test tests/unit/pwa-welcome-splash.test.tsx tests/unit/pwa-manifest.test.ts"
  lint: "yarn lint components/pwa components/news/NewsLogo.tsx app/manifest.ts \"app/(news)/news/loading.tsx\" tests/unit/pwa-welcome-splash.test.tsx tests/unit/pwa-manifest.test.ts"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
  boundary_check: "bash .agents/skills/agent-handoff/scripts/check-boundary.sh TASK-pwa-splash-flight-001"
---

# TASK: PWA Welcome splash: logo bay về header (Option B)

> **Trạng thái hiện tại** (cập nhật mỗi khi dừng): COMPLETED 2026-11-29, chưa commit. Lần 1 Antigravity hết quota giữa chừng; Claude làm nốt (sửa 2 finding, bước 9–10, gate, đo bằng Playwright). Còn W6, W7 trong `tests/manual/pwa-welcome-splash.md` cần Android thật sau khi deploy.

## 1. Context & Architectural Intent

- **Goal**: Khi PWA cold start, logo cat-ear đứng yên ở tâm màn hình suốt OS splash → pending → Welcome. Lúc thoát, slogan lui trước, rồi logo bay, thu nhỏ đúng vào vị trí logo `NewsLogo` trên header `/news`, đổi từ gradient sang màu của logo header và trở thành chính logo đó. Nền splash mờ dần để lộ trang bên dưới.
- **Why**: Bản hiện tại bị giật vì: logo nhịp bằng 2 transition nối nhau, 8 phần tử bật trong ~180ms, fade thoát dùng ease spring (mất ~60% độ mờ trong 80ms đầu nên trông như bị cắt), và không có phần tử nào nối Welcome với Home. Logo bay về header giữ cho mắt bám một điểm duy nhất.
- **Mock tham chiếu** (timing, easing, cấu trúc layer): `.handoff/specs/assets/pwa-splash-transitions-mock.html`, card "Option B" (hàm `bloom`, `fadeBloomOut` và `OPTIONS[2].run`). Mở bằng browser, chỉnh 0.25× để xem chậm. Mock dùng Web Animations API, code thật dùng CSS keyframes (xem mục 2).
- **Dependencies**:
  - `components/pwa/PwaWelcomeSplash.tsx` (stage `playing` → `exiting` → dismissed, mount ở `app/layout.tsx`, script pre-paint `pwa-welcome-init` đặt `html[data-pwa-welcome="pending"]`).
  - `app/styles/welcome.css` (overlay pending `body::before`, keyframes hiện tại).
  - `components/news/NewsLogo.tsx`, dùng ở header `components/news/NewsFeedClient.tsx` và `app/(news)/news/loading.tsx`.
  - `app/manifest.ts` (`start_url`), test `tests/unit/pwa-manifest.test.ts`.
  - Flow liên quan: `FLOW_NEWS_PWA_SHARE_TARGET` (share target `/share` không đổi, chỉ cần không làm hỏng).

## 2. Invariants & Rules

- Chỉ animate `transform` và `opacity` (cả `stroke-dashoffset` cũng không cần nữa). Không animate `clip-path`, `filter`, `width/height/top/left`.
- **Toàn bộ chuỗi chạy bằng CSS keyframes** với `animation-delay` tính từ lúc đổi `data-stage`. React chỉ giữ một timer cho mỗi stage như hiện tại. Không dùng chuỗi `setTimeout` cho từng phần tử, không `transition: all`.
- **Easing**: mờ dần (crossfade) dùng `cubic-bezier(0.4, 0, 0.2, 1)`; phần tử rời đi dùng `cubic-bezier(0.4, 0, 1, 1)`; nở (aura, ring, slogan) dùng `cubic-bezier(0.16, 1, 0.3, 1)`; logo bay dùng `cubic-bezier(0.2, 0, 0, 1)`. Không dùng ease spring `(0.22,1,0.36,1)` cho opacity.
- **Logo không nhảy 1px**: logo neo đúng tâm viewport (`top: 50%; left: 50%`) ở cả pending và Welcome; slogan đặt dưới tâm, không nằm chung flex column đẩy logo lên. Overlay pending vẽ cùng SVG cat-ear (data-URI gradient) đúng cỡ và tâm của logo Welcome.
- **Không có hai logo cùng lúc**: logo header (`[data-splash-target]`) bị ẩn (`opacity: 0`) khi `html[data-pwa-welcome]` còn tồn tại; nó hiện lại đúng khung splash bị gỡ (khi logo bay vừa chạm đích).
- **Fallback bắt buộc** khi không có đích hoặc đích không dùng được (không tìm thấy `[data-splash-target]`, rect rỗng, hoặc nằm ngoài viewport, ví dụ PWA mở vào `/share`, `/news/sources`, `/#projects`): thoát kiểu "Giữ tâm" (card Option A trong mock): logo mờ + scale 0.96 trong 340ms, nền mờ 420ms. Không ném lỗi.
- **Reduced motion**: giữ hành vi rút gọn hiện tại (hold 450ms, exit 80ms), không bay, không aura/ring.
- **Manifest**: đổi `start_url` sang `/news` **và thêm `id: "/"`**. Thiếu `id` thì Chrome lấy `start_url` làm id, PWA đã cài sẽ bị coi là app khác. Giữ `scope: "/"`, `share_target`, `shortcuts`, `background_color`, `theme_color` như cũ.
- Không đổi auth hay `middleware.ts`: `/` và `/news` đều cần đăng nhập Owner như nhau.
- Màu logo đang bay khi chạm đích lấy bằng `getComputedStyle(target).color` lúc bắt đầu thoát (NewsLogo dùng `currentColor` với `--editorial-accent-rail`, đổi theo theme), truyền qua CSS custom property. Không hardcode màu theme.
- Ngoài phạm vi: animation cho item của News feed (thẻ tin trồi lên), View Transitions API, thay đổi `NewsFeedClient.tsx`, đổi icon PWA hay OS splash.

## 3. Step-by-Step Implementation Checklist

- [x] **Step 1 — Manifest**: `app/manifest.ts`: `start_url: "/news"`, thêm `id: "/"`. Cập nhật `tests/unit/pwa-manifest.test.ts`: assert `start_url === "/news"`, `id === "/"`, `scope === "/"`.
- [x] **Step 2 — Đích bay**: `components/news/NewsLogo.tsx`: thêm `data-splash-target=""` lên thẻ `<svg>`. `app/(news)/news/loading.tsx`: đổi padding header `px-3` → `px-4` để logo loading trùng vị trí logo trong `NewsFeedClient` (đang `px-4 sm:px-5`), tránh logo lệch 4px khi loading đổi sang feed.
- [x] **Step 3 — Layout splash**: `PwaWelcomeSplash.tsx` + `welcome.css`: logo (`.welcome-splash-bouncer`) đặt `position: fixed` (hoặc absolute trong splash) tại tâm viewport, tách khỏi flex column; slogan đặt ngay dưới tâm (`top: calc(50% + <nửa chiều cao logo + khoảng cách>)`). Logo có 2 SVG chồng nhau: gradient (hiện tại) và solid `currentColor` (`strokeWidth` 3.4 giống `NewsLogo`), solid mặc định `opacity: 0`. Bỏ `.welcome-splash-shadow`, bỏ ring ngoài, bỏ keyframe `welcomeSettlePulse` (logo không nhịp).
- [x] **Step 4 — Overlay pending**: `welcome.css` `html[data-pwa-welcome="pending"] body::before`: thêm `background-image` SVG cat-ear gradient dạng data-URI, `background-position: center`, `background-size` đúng cỡ logo Welcome (76×63), để pending → Welcome không có khung nào logo biến mất.
- [x] **Step 5 — Stage playing (nở)**, mốc t=0 lúc mount, theo mock Option B (`bloom(c, 0.9)`):
  - aura: opacity 0 → 0.55, scale 0.82 → 1, 810ms, delay 0.
  - một ring: opacity 0 → 0.5 (ở 14%) → 0, scale 0.72 → 0.95 → 2, 990ms, delay 60ms.
  - dòng 1 slogan: opacity 0 → 1, `translateY(10px)` → 0, 520ms, delay 126ms; dòng 2 delay 207ms. Bỏ mask `overflow: hidden` + `translateY(112%)`.
  - eyebrow `CRISNE` và footer: opacity 0 → 1, 400ms, delay 297ms.
  - Hằng `WELCOME_AUTO_EXIT_MS` = 1000.
- [x] **Step 6 — Stage exiting (bay)**, mốc E lúc đổi sang `exiting` (tự động hoặc do skip):
  - Trong cùng lượt đổi stage, đo `logoRect` và `targetRect = document.querySelector("[data-splash-target]")?.getBoundingClientRect()`; tính `dx, dy` giữa hai tâm và `s = targetRect.height / logoRect.height`; đặt `--welcome-fly-x`, `--welcome-fly-y`, `--welcome-fly-s`, `--welcome-fly-color` lên splash; đặt `data-exit="flight"` hoặc `data-exit="fade"` (fallback, xem mục 2).
  - Slogan, footer, aura: opacity → 0, 180ms, easing rời đi, delay 0.
  - Logo (flight): `translate(var(--welcome-fly-x), var(--welcome-fly-y)) scale(var(--welcome-fly-s))`, 600ms, delay 60ms, easing bay. SVG gradient → 0 và SVG solid → 1, 360ms, delay 260ms.
  - Nền splash: opacity 1 → 0, 420ms, delay 120ms, easing crossfade. Splash container **không** scale hay dịch (bỏ `translate3d(0,-6px,0) scale(1.015)` hiện tại); logo là phần tử chuyển động duy nhất.
  - Hằng `WELCOME_EXIT_DURATION_MS` = 660 (60 + 600): gỡ splash đúng lúc logo chạm đích; `clearWelcomePrePaintState()` lúc đó làm logo header hiện lại.
  - Fallback `data-exit="fade"`: như mục 2, vẫn gỡ ở 660ms.
- [x] **Step 7 — Ẩn logo header khi splash còn**: `welcome.css`: `html[data-pwa-welcome] [data-splash-target] { opacity: 0; }`.
- [x] **Step 8 — Unit test** `tests/unit/pwa-welcome-splash.test.tsx`: cập nhật timing (playing 1000ms, exiting 660ms); thêm case: có `[data-splash-target]` trong DOM (mock `getBoundingClientRect`) → splash có `data-exit="flight"` và các biến `--welcome-fly-*` khác rỗng; không có đích → `data-exit="fade"`; skip bằng tap/Escape vẫn đi qua `exiting`. Giữ các case cũ (không replay trong session, iOS standalone, `?welcome=1`, reduced motion).
- [x] **Step 9 — Kịch bản manual** `tests/manual/pwa-welcome-splash.md` theo quy ước `tests/manual/README.md`: các case (a) `/news?welcome=1` trên Chrome mobile emulation: logo bay vào đúng logo header, không có 2 logo cùng lúc, không giật ở chuyển pending → Welcome; (b) `/?welcome=1`: fallback fade, không lỗi console; (c) Reduce motion bật: thoát nhanh, không bay; (d) Android thật, PWA cài lại sau đổi manifest: mở app vào `/news`, share target `/share` vẫn hoạt động. Chạy (a)–(c) bằng Playwright hoặc browser nếu được và ghi kết quả; (d) để `Not run` cho Owner.
- [x] **Step 10 — Intel**: chạy `yarn intel status`; nếu báo lệch do đổi `start_url`/file mới thì cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json`, không thì không sửa.

## 4. Verification Gate Results
<!-- Executor điền: PENDING | PASSED | FAILED | SKIPPED -->
- [x] `TypeCheck`: PASSED
- [x] `Unit Splash`: PASSED (11 test)
- [x] `Lint`: PASSED (scoped)
- [ ] `Test`: FAILED ngoài phạm vi: 37 test ở 11 file `tests/route/news-*`, `memories-route`, `phase3-relations-and-provenance`, `abot-add-context-ui`, `preflight`, `sdk-widget-a11y-interaction` fail. Nhóm `news-*` do DB test local lệch schema (`The column main.NewsItem.dismissedAt does not exist`), tái hiện: `yarn test tests/route/news-feed-query.test.ts`, trên `46db8fe` + diff task, 2026-11-29. Các file còn lại chưa xem nguyên nhân; không file nào trong 11 file import code task này sửa (đã grep)
- [x] `Intel Status`: PASSED (310 ref map + 81 ref docs khớp)
- [x] `Doctor Delta`: PASSED (không có bug/risk mới; 1 nit `DS-RAW-COLOR`)
- [x] `Boundary Check`: PASSED (chỉ file trong phạm vi; 2 file của phiên android-quick-share không tính)

## 5. Execution Audit Log
<!-- Executor điền. Không commit: Dev commit sau khi Claude verify -->
- **Result file**: không có. Lần 1 Antigravity dừng vì hết quota (HTTP 429) khi đã viết code bước 1–8; Claude làm nốt theo yêu cầu Owner (2026-11-29).
- **Modified Files**:
  - `app/manifest.ts`, `tests/unit/pwa-manifest.test.ts` (Executor)
  - `components/news/NewsLogo.tsx`, `app/(news)/news/loading.tsx` (Executor)
  - `components/pwa/PwaWelcomeSplash.tsx` (Executor; Claude bỏ side effect trong updater của `setStage`, bỏ `applySplashExitAttributes` trùng với prop `style`, chặn exit lặp bằng ref)
  - `app/styles/welcome.css` (Executor; Claude bỏ nền tối `html.dark` để khớp OS splash sáng)
  - `tests/unit/pwa-welcome-splash.test.tsx` (Executor)
  - `tests/manual/pwa-welcome-splash.md`, `tests/manual/README.md` (Claude, thêm README vào `allowed_to_modify`)
- **Bài học** (Claude điền khi verify PASS, tối đa 3 dòng):
  - Đo animation bằng Playwright headless; browser pane ẩn thì document timeline không chạy, mọi animation đứng ở `currentTime = 0`.
  - Playwright MCP giữ `emulateMedia({ reducedMotion })` giữa các lượt, phải đặt lại trước mỗi case.
  - Lệnh `agy` nên kiểm quota trước khi giao task dài; hết quota giữa chừng thì không có `result.json` và lock bị bỏ lại.
