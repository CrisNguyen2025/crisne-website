---
task_id: "TASK-pwa-splash-minimal-001"
branch: "main"
version: "3.0.0"
type: "implement"
priority: "P2"
status: "COMPLETED"
assigned_executor: "claude"
max_attempts: 3
current_attempt: 1

boundaries:
  allowed_to_modify:
    - "components/pwa/pwa-welcome-init.ts"
    - "components/pwa/PwaWelcomeSplash.tsx"
    - "app/styles/welcome.css"
    - "app/layout.tsx"
    - "app/manifest.ts"
    - "public/pwa-icon-192.png"
    - "public/pwa-icon-512.png"
    - "public/pwa-icon-maskable-512.png"
    - "tests/unit/pwa-welcome-splash.test.tsx"
    - "tests/unit/pwa-manifest.test.ts"
    - "tests/manual/pwa-welcome-splash.md"
    - ".handoff/specs/assets/pwa-splash-option-a-mock.html"
    - ".handoff/BACKLOG.md"
  continues_dirty: []
  read_only_references:
    - "components/news/NewsLogo.tsx"
    - "lib/news/paths.ts"
    - "middleware.ts"
  strictly_forbidden:
    - "package.json"
    - "yarn.lock"
    - "middleware.ts"

deploy_steps:
  - "Owner cài lại PWA trên Android (hoặc chờ Chrome cập nhật WebAPK) để lấy icon ?v=3, rồi chạy W6–W8 trong tests/manual/pwa-welcome-splash.md"

fast_gate: ["type_check", "unit_splash"]
verification_gate:
  type_check: "yarn tsc --noEmit -p ."
  unit_splash: "yarn test tests/unit/pwa-welcome-splash.test.tsx tests/unit/pwa-manifest.test.ts"
  lint: "yarn lint app/layout.tsx app/manifest.ts components/pwa tests/unit/pwa-welcome-splash.test.tsx tests/unit/pwa-manifest.test.ts"
  test: "yarn test"
  intel_status: "yarn intel status"
  doctor_delta: "yarn doctor --since HEAD --check"
---

# TASK: PWA Welcome splash tối giản, nối liền splash Android (Option A)

> **Trạng thái hiện tại**: COMPLETED 2026-12-01, chưa commit. Code và gate local pass, W1–W5 pass bằng Playwright. Còn W6–W8 trên Android thật sau khi deploy.

## 1. Context & Architectural Intent

- **Goal**: Mở PWA trên Android đi thẳng từ splash của hệ điều hành vào `/news` mà mắt không thấy chỗ nối: splash Android → Welcome vẽ lại đúng logo, cùng cỡ, cùng chỗ → giữ 300ms → logo bay về header.
- **Why**: Owner thấy 3 lỗi trên máy thật với bản Option B (`TASK-pwa-splash-flight-001`):
  1. Giật ở vùng top: `<Script strategy="beforeInteractive">` trong App Router chỉ chạy khi bootstrap của Next chạy (`node_modules/next/dist/client/app-bootstrap.js`, `loadScriptsInSequence`), nên `/news` paint trước rồi overlay mới phủ. Đồng thời meta `theme-color` của trang (`#ffffff` / `#050505`) đổi màu status bar ngay lúc đó.
  2. Logo có viền: icon cũ có nền và quầng xanh, mask tròn 160dp của splash Android ([Android Splash screens](https://developer.android.com/develop/ui/views/launch/splash-screen)) làm lộ vòng tròn.
  3. Không liền mạch: logo Welcome 76×63 nhỏ hơn logo splash, đặt giữa viewport web (lệch xuống nửa status bar), thêm aura, ring, slogan, footer.
- **Mock tham chiếu**: `.handoff/specs/assets/pwa-splash-option-a-mock.html` (card A; card 0 tái hiện lỗi cũ).
- **"Concept Zalo"**: chưa có tài liệu chính thức về màn khởi động của Zalo; hiểu theo hướng logo đứng yên đúng chỗ rồi vào thẳng app.

## 2. Invariants & Rules

- Mở từ share (`/share`, `/share/...`) không chạy splash, không chèn meta (`FLOW_NEWS_PWA_SHARE_TARGET`).
- Script pre-paint là thẻ `<script>` thường trong `<head>` của `app/layout.tsx`, nội dung lấy từ `PWA_WELCOME_INIT_SCRIPT`. Key session `WELCOME_SEEN_KEY` chỉ khai báo một chỗ (`components/pwa/pwa-welcome-init.ts`).
- Meta `theme-color` tạm (`data-pwa-welcome-theme`) được chèn đầu `<head>` (meta khớp đầu tiên theo thứ tự cây thắng, [HTML spec](https://html.spec.whatwg.org/multipage/semantics.html#meta-theme-color)) và chỉ gỡ lúc splash đóng, không gỡ ở lần render hydrate.
- Overlay pending và Welcome dùng chung `--welcome-logo-w`, `--welcome-bar-offset` để logo không xê dịch.
- Giữ: bay về `[data-splash-target]`, fallback mờ tại chỗ, chạm/Esc để bỏ qua, mỗi session một lần, reduced motion (giữ 300ms, mờ 80ms, không bay).
- Ngoài phạm vi: `theme-init` (cũng dùng `beforeInteractive`, có thể nháy dark mode toàn site) — Owner chưa duyệt; `apple-icon.png`, `app/icon.png`.

## 3. Step-by-Step Implementation Checklist

- [x] **Icon**: sinh lại `public/pwa-icon-192.png`, `pwa-icon-512.png`, `pwa-icon-maskable-512.png` (nền phẳng `#f7f7f5`, logo gradient rộng 40% icon, trong safe zone) bằng script một lần dùng `sharp` có sẵn trong `node_modules`, không commit script, không thêm dependency. `PWA_ICON_VERSION` → `"3"`.
- [x] **Pre-paint**: `components/pwa/pwa-welcome-init.ts`; `app/layout.tsx` render `<script dangerouslySetInnerHTML>` trong `<head>`, bỏ `<Script id="pwa-welcome-init">`.
- [x] **Welcome**: bỏ aura, ring, slogan, footer (markup + CSS) và font `Newsreader` (`--font-welcome-serif`) chỉ welcome dùng. Giữ 300ms, thoát 660ms.
- [x] **Unit test**: test script pre-paint (standalone, đã xem, share, `?welcome=1`, meta đứng đầu `<head>`), test gỡ meta khi đóng, cập nhật timing.
- [x] **Manual**: `tests/manual/pwa-welcome-splash.md` W1–W8, chạy W1–W5.

## 4. Verification Gate Results

- [x] `TypeCheck`: PASSED
- [x] `Unit Splash`: PASSED (16 test)
- [x] `Lint`: PASSED (scoped)
- [x] `Test`: PASSED (167 file, 1578 pass, 8 skip)
- [x] `Intel Status`: PASSED (358 ref map + 89 ref docs khớp)
- [x] `Doctor Delta`: PASSED (không có bug/risk mới)

## 5. Execution Audit Log

- **Modified Files**: như `allowed_to_modify`.
- **Bài học**:
  - `next/script` `beforeInteractive` trong App Router không chạy trước paint đầu; trạng thái cần có trước paint phải là `<script>` thường trong `<head>`.
  - Hiệu ứng trong nhánh "ẩn" của component dùng `useSyncExternalStore` cũng chạy ở lần render hydrate (snapshot server); đừng dọn trạng thái pre-paint không hoàn lại được ở đó.
