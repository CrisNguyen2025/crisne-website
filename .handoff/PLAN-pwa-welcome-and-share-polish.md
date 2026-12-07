# Plan — Nâng cấp PWA Welcome Splash & Màn Share News chuyển mượt vào Home (Clean Production)

- **Ngày tạo:** `2026-12-04`
- **Trạng thái:** `COMPLETED` (Đã triển khai đồng bộ hệ màu CGent Dark Obsidian `#07080C` + khay gắn nhanh `personalNote`/`#tag` trên `ShareTargetClient`)
- **Phạm vi liên quan:** `docs/adr/0019-owner-only-site-no-public-news.md`, `docs/adr/0016-news-ingest-worker-separate-service.md`, `docs/design-system.md`, `.handoff/specs/TASK-pwa-splash-minimal-001.md`, `FLOW_NEWS_PWA_SHARE_TARGET`

---

## 0. Thẩm định Tiền kiểm (`cris-how-to-sync` 5W1H) & Baseline Doctor

### 0.1 Kết luận `yarn intel how-to-sync`

- **Kết luận:** 🟢 **NÊN (APPROVED)** — `+0` npm dependencies (không thêm Lottie, GSAP, Three.js), `+0` thay đổi DB schema/Prisma/env, giữ nguyên kiến trúc Next.js App Router + Service Worker `public/sw.js`.
- **Bất biến ADR (`ADR-0016`, `ADR-0019`):** 🟢 Không vi phạm.
- **Thuật ngữ `GLOSSARY.md`:** 🟢 Không vi phạm (dùng đúng `Owner`, `News Item`, `News Inbox`, `PWA Share Target`; tránh các từ trong `_Avoid_`).

### 0.2 Phân tích 5W1H

| Trục | Nội dung chốt |
|---|---|
| **Why** | Khắc phục 10 điểm gãy thị giác & race condition thực tế khi cold-start PWA (`PwaWelcomeSplash` → `/news` hoặc `/`) và khi nhận link từ app ngoài (`POST /share/quick` qua `public/sw.js` hoặc fallback `GET /share` qua `ShareTargetClient`) trước khi tự đóng hoặc mở vào Home (`/news`). |
| **What** | Gom hệ brand assets sẵn có của Owner thành registry dùng chung; khâu nối chuỗi chuyển cảnh 60fps chỉ bằng GPU compositor (`transform`, `opacity`); sửa bug nháy status bar đen `#08080a` trên `/share`; triệt tiêu CLS và race `window.close()` vs thao tác mở `/news`; dọn nợ `DS-*` và `CONV-ESCAPE-HATCH` trên các file chạm tới. |
| **Who** | `Owner` sử dụng PWA standalone trên Android/iOS và trình duyệt mobile/desktop. |
| **Where** | Cụm `components/pwa/*`, `app/styles/welcome.css`, `app/(news)/share/page.tsx`, `components/news/{ShareTargetClient,NewsLogo,NewsSkeletons}.tsx`, `components/roadmap/PublicationHome.tsx`, `app/styles/globals.css`, `public/sw.js`. Ngoài phạm vi: Cris AI (`/portfolio`, `components/floating-bot/**`), `roadmap-rag-assistant/`, `news-ingest-worker/`. |
| **When** | Lúc cold-start standalone (`sessionStorage["crisne:pwa-welcome:v2"]` chưa có, hoặc `?welcome=1`) và lúc mở `PWA Share Target` (`POST /share/quick`, `GET /share`). |
| **How** | Triển khai 4 batch độc lập, bổ sung unit test + kiểm chứng Playwright `requestAnimationFrame` telemetry + đồng bộ `cris-workspace-map.json` trong cùng commit. |

### 0.3 Baseline `yarn doctor --scope ui` (đo ngày `2026-12-04` @ `bd3c932b`)

- **Kết quả tổng:** `0 bug`, `0 risk` (`BUILD-TSC`: 0, `BUILD-ESLINT`: 0, `CIRCULAR-IMPORT`: 0, `INTEL-STATUS`: 0, `FE-SERVER-IMPORT`: 0, `FE-EFFECT-FETCH`: 0, `SEC-SECRET`: 0, `DS-ICON-LIB`: 0).
- **Finding nằm trực tiếp trên các file sẽ chạm — dọn sạch luôn trong các batch:**
  1. `components/pwa/PwaWelcomeSplash.tsx:313` — `CONV-ESCAPE-HATCH`: `eslint-disable-next-line @next/next/no-img-element` thiếu `-- <lý do>`.
  2. `components/news/ShareTargetClient.tsx:31` — `CONV-ESCAPE-HATCH`: `eslint-disable-next-line @next/next/no-img-element` thiếu `-- <lý do>`, kèm `size-[76px]` tại dòng 39 (`DS-ARBITRARY-VALUE`) và `<Link>` đóng vai nút chính chưa bọc qua `<Button asChild>` (`docs/design-system.md`).
  3. `components/news/NewsSkeletons.tsx:31` — `CONV-ESCAPE-HATCH`: `eslint-disable-next-line @next/next/no-img-element` thiếu `-- <lý do>`.
- **Quy ước đơn vị & CSS:** chuyển các giá trị `px` cố định trong phần sửa/thêm mới của `app/styles/welcome.css` và `app/styles/globals.css` (vùng `.share-*`) sang `rem` chuẩn (chỉ giữ `1px` cho đường viền hairline vật lý khi cần), tuân thủ `docs/design-system.md`.

### 0.4 Checklist đồng bộ 3 pha (`cris-code-intel`)

- **Pha Trước:** đã chạy `yarn doctor --scope ui` và `yarn intel trace FLOW_NEWS_PWA_SHARE_TARGET`.
- **Pha Trong:** cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json` (`FLOW_NEWS_PWA_SHARE_TARGET`: phản ánh cơ chế Smart Auto-Close huỷ timer khi Owner tương tác và trạng thái `opening` chuyển mượt sang `/news`).
- **Pha Sau:** `yarn intel status` pass (`exit 0`), `yarn doctor --check` pass (`0` bug/risk mới; chạy `--update-baseline` nếu giảm được finding cũ).

---

## 1. Hệ Brand Assets của Owner & Ngôn ngữ Thị giác ("Free-style trên Assets thật")

### 1.1 Kiểm kê & gom đầu mối Assets thật trong repo

Thay vì rải chuỗi `"/pwa-icon-192.png?v=5"` ở nhiều component, gom về 1 module chuẩn `lib/pwa/brand-assets.ts` (và re-export `NEWS_BRAND_ICON_SRC` từ `components/news/NewsLogo.tsx` để giữ 100% tương thích import cũ):

| Hằng số / Asset | File nguồn trong repo | Vai trò |
|---|---|---|
| `NEWS_BRAND_ICON_SRC` | `public/pwa-icon-192.png` (`?v=5`) | Cat-ear emblem nền tròn chuẩn dùng cho `PwaWelcomeSplash`, `ShareTargetClient`, `NewsLogo`, `NewsFlowLoader`, `public/sw.js` |
| `NEWS_BRAND_ICON_512_SRC` | `public/pwa-icon-512.png` (`?v=5`) | Dùng cho `srcSet` (`192w / 512w` hoặc `1x / 2x`) để emblem sắc nét trên màn hình Retina/3x của Android & iOS |
| `NEWS_BRAND_MASKABLE_SRC` | `public/pwa-icon-maskable-512.png` (`?v=5`) & `public/apple-icon.png` | Launcher icon OS / Android WebAPK (`app/manifest.ts`) |
| Đích bay `[data-splash-target]` | `components/news/NewsLogo.tsx:17` (`/news`) & `components/roadmap/PublicationHome.tsx:199` (`/`) | Điểm đáp vật lý của emblem ở header (`size-8 sm:size-9`) cạnh `News` (`Fraunces` italic `--font-display`) và `<CrisLogo />` |
| **Extension Slot cho Owner** | `CUSTOM_WELCOME_EMBLEM_SRC: string \| null = null` | Nếu Owner muốn thả file SVG/WebP riêng vào `public/`, chỉ cần trỏ 1 hằng số duy nhất này |

### 1.2 Concept Thị giác ("Editorial Glass & Crisp Signal")

- **Nền đồng nhất 100% với OS Launch (`#ffffff`):** khớp `app/manifest.ts` (`background_color: "#ffffff"`, `theme_color: "#ffffff"`) để khung cuối của Android/iOS OS Splash nối sang khung đầu của `pending` không lệch dù chỉ 1 sắc độ.
- **Ambient Specular Halo (100% GPU `transform` + `opacity`):** đặt một vòng `.welcome-splash-halo` mảnh phía sau emblem (radial wash xanh `#0866FF` rất nhẹ + viền mảnh `rgba(15, 23, 42, 0.06)`), nhịp thở nhẹ `scale(0.94 -> 1.04)` và mờ dần trước khi bay, không dùng `filter: blur` nặng hay animate layout.
- **Chữ ký Editorial dưới đáy:** giữ cặp `"from"` + `"CrisNe"` (bảo toàn unit test hiện có) với kerning gọn gàng và chuyển động fade-rise GPU (`translate3d(0, 0.25rem, 0)`).
- **Share Stage & Glass Dock:** kế thừa `.share-brand-surface`, `.share-medallion`, `.share-orbit-beam`, `.share-sonar-ring`, `.share-glass-dock` hiện có; nâng độ nét Retina (`srcSet`), chuyển biểu tượng trong medallion (Emblem ↔ `Check` / `Clock` / `AlertCircle`) bằng **cross-scale GPU** thay vì bật/tắt `display: none`, và thêm trạng thái `opening` khi bấm `"Mở ngay"` / `"Về News"`.

---

## 2. Audit 10 Điểm Gãy Thực Tế Trong Code Hiện Tại (Root Causes)

| Mã | Vị trí (`file:line`) | Vấn đề thực tế | Hướng xử lý dứt điểm |
|---|---|---|---|
| **G1** | `app/styles/welcome.css:15-26`, `:81-93`; `components/pwa/PwaWelcomeSplash.tsx:257, 314` | `body::before` chỉ hiện khi `data-pwa-welcome="pending"` (`inset: 0`, `background-size: 80px 80px`), bị gỡ ngay frame đầu khi `PwaWelcomeSplash` chuyển sang `"playing"` (`left: 50%; top: 50%; margin: -40px`). Có nguy cơ nháy 1 frame khi `<img>` chưa decode hoặc lệch `0.5px` trên viewport lẻ pixel. | Đồng bộ hình học căn giữa tuyệt đối bằng `rem` (`5rem`, `-2.5rem`), giữ lớp nền chờ cho tới frame emblem sẵn sàng (`decode()`/`complete` fallback an toàn) để chuyển `pending → playing` = 0 nháy. |
| **G2** | `app/(news)/news/loading.tsx:1-12`; `components/news/NewsSkeletons.tsx:24-40`; `components/pwa/PwaWelcomeSplash.tsx:197-205, 281` | Cold-start `/news` có thể đang stream `NewsFlowLoader` qua `Suspense` khi mốc `650ms` gõ tới. Lúc đó `[data-splash-target]` của header chưa mount → splash kết luận không có đích và rớt về `fade` oan, ngay sau đó header mới bật ra gây giật 2 nhịp. | Gắn `data-news-flow-loader=""` lên `NewsFlowLoader`. Khi hết `650ms` mà chưa có `[data-splash-target]` nhưng đang thấy `[data-news-flow-loader]`, chờ thêm tối đa `WELCOME_TARGET_GRACE_MS = 180ms` qua `MutationObserver` (hễ header mount là bay ngay). |
| **G3** | `app/styles/welcome.css:29-31`; `components/pwa/PwaWelcomeSplash.tsx:20-21, 269-271` | `html[data-pwa-welcome] [data-splash-target] { opacity: 0 }` khoá logo đích ở `0` tới tận khi `setTimeout(540ms)` xoá attribute và unmount splash cùng tick. Sai số 1 frame giữa CSS timeline và `setTimeout` gây chớp mất logo hoặc đè 2 lớp. | Thêm pha `handoff` ở `90ms` cuối pha `flight` (`html[data-pwa-welcome="handoff"]`): `[data-splash-target]` fade-in `0 → 1` chồng khớp lúc bouncer fade-out `1 → 0`. |
| **G4** | `components/pwa/PwaWelcomeSplash.tsx:120-124, 270` | `meta[data-pwa-welcome-theme="#ffffff"]` giữ nguyên tới hết `540ms` của exit, trong khi backdrop đã mờ gần hết ở `~220ms`, khiến status bar máy bật Dark Mode (`#050505`) đổi màu khựng trễ sau khi giao diện đã lộ. | Gỡ `removeWelcomeThemeColor()` ở mốc `WELCOME_THEME_RELEASE_MS = 220` trong pha `exiting` (và gọi lại an toàn khi dismiss để idempotent). |
| **G5** | `app/(news)/share/page.tsx:17-20` vs `app/styles/globals.css:1273` | **BUG:** `/share` export `viewport.themeColor: "#08080a"` (tối đen) cho cả light lẫn dark, trong khi `.share-brand-surface` và `manifest.ts` là nền trắng `#ffffff` → mở `/share` bị nháy thanh status bar đen thui trên nền trắng. | Sửa `viewport.themeColor` của `app/(news)/share/page.tsx` thành `#ffffff` khớp hoàn toàn với `.share-brand-surface` và `public/sw.js`. |
| **G6** | `components/news/ShareTargetClient.tsx:154-161`; `public/sw.js:620, 679-685` | Timer `window.close()` (`700ms` sau `saved`) vẫn chạy dù Owner vừa chạm tay vào nút `"Mở ngay"` hoặc tương tác trên Dock ở ~`650ms`, cắt ngang thao tác chuyển sang Home. | Thêm **Smart Auto-Close**: mọi sự kiện `pointerdown`, `keydown` trên Dock hoặc click điều hướng đều gọi `cancelAutoClose()` ngay lập tức. |
| **G7** | `components/news/ShareTargetClient.tsx:253-257`; `public/sw.js:551-552, 604, 684` | Dòng `"Đã xong · vuốt Back để quay lại"` chỉ mount/bỏ `hidden` sau `300ms` nếu `window.close()` bị chặn, làm `.share-glass-dock` cao thêm ~`1.6rem` và đẩy toàn bộ nội dung giật lên (**CLS > 0**). | Luôn giữ slot chiều cao cố định (`min-h-5` / `min-height: 1.25rem`) và điều khiển hiển thị bằng `opacity` transition (`CLS = 0`). |
| **G8** | `components/news/ShareTargetClient.tsx:244-250`; `public/sw.js:602` | Chưa `router.prefetch("/news")`; bấm `"Mở ngay"` / `"Về News"` chưa có phản hồi `opening` tức thì ở `0ms` trong lúc server SSR tải dữ liệu `/news`. | `router.prefetch(NEWS_PATH)` ngay khi mount `ShareTargetClient`; thêm trạng thái `opening` (`"Đang mở News…"` + quỹ đạo nhẹ) cho cả `ShareTargetClient` và `public/sw.js`. |
| **G9** | `public/sw.js:441-451, 612, 662` vs `lib/news/share-preview.ts:71-73` | Lệch copy giữa SW và SSR với link TikTok (`public/sw.js` thiếu tiền tố `"Đã thêm vào hàng đợi · "`); các icon trong `.medallion` của `sw.js` chuyển bằng `display: none/block` nên khựng. | Đồng bộ copy TikTok giống `share-preview.ts`; đổi `.medallion` sang cross-scale GPU (`opacity` + `transform: scale(...)`). |
| **G10** | `PwaWelcomeSplash.tsx:313`, `ShareTargetClient.tsx:31, 39`, `NewsSkeletons.tsx:31`, `welcome.css` | 3 finding `CONV-ESCAPE-HATCH`, 1 finding `DS-ARBITRARY-VALUE` (`size-[76px]`), `<Link>` đóng vai nút chính chưa qua `<Button asChild>`, và giá trị `px` cố định trong `welcome.css`. | Bổ sung `-- <lý do>` cho 3 `eslint-disable`, đổi `size-[76px]` → `size-19`, dùng `<Button asChild>`, chuẩn hoá `rem`. |

---

## 3. Motion Choreography & Sơ đồ Luồng Chuyển Cảnh

### 3.1 Vòng đời `PwaWelcomeSplash` từ OS Cold Start vào Home (`/` hoặc `/news`)

```mermaid
stateDiagram-v2
    [*] --> OS_Launch: Mo PWA standalone tu Home Screen
    OS_Launch --> Pending: PWA_WELCOME_INIT_SCRIPT dat data-pwa-welcome="pending"
    Pending --> Playing: PwaWelcomeSplash mount va emblem san sang (0ms -> 650ms)
    Playing --> GraceWait: Het 650ms chua thay [data-splash-target] nhung co [data-news-flow-loader]
    GraceWait --> ExitingFlight: Thay [data-splash-target] trong <= 180ms
    GraceWait --> ExitingFade: Het 180ms van chua co target (giu dung 1 nhip)
    Playing --> ExitingFlight: Co [data-splash-target] hop le
    Playing --> ExitingFade: Trang khong co target hoac prefers-reduced-motion (350ms hold)
    ExitingFlight --> ThemeRelease: +220ms go meta[data-pwa-welcome-theme]
    ThemeRelease --> Handoff: 90ms cuoi dat data-pwa-welcome="handoff" (chong opacity 0->1)
    Handoff --> Dismissed: Het 540ms go splash va attribute
    ExitingFade --> Dismissed: Mo dan 540ms (hoac 80ms neu reduced-motion)
    Dismissed --> [*]
```

### 3.2 Vòng đời `PWA Share Target` (`POST /share/quick` & `GET /share`) → Tự đóng hoặc Mở mượt vào `/news`

```mermaid
flowchart TD
    ShareIntent["Owner chia se URL vao PWA (/share/quick hoac /share)"] --> SwCheck{"public/sw.js dang kiem soat?"}
    SwCheck -->|"Co (handleQuickShare)"| SwLoading["Trang tinh #ffffff · data-state='sending'"]
    SwCheck -->|"Chua (303 Fallback route)"| SsrAuth["app/(news)/share/page.tsx kiem Owner · themeColor=#ffffff"]
    SsrAuth --> ReactLoading["ShareTargetClient · router.prefetch('/news')"]

    SwLoading --> ResultState{"Ket qua: saved / duplicate / queued / auth / error"}
    ReactLoading --> ResultState

    ResultState -->|"saved / duplicate / queued"| ArmClose["Bat Smart Auto-Close (700/900/1400ms) + Cross-scale icon"]
    ArmClose -->|"Khong tuong tac"| TryClose["window.close()"]
    TryClose -->|"Bi trinh duyet chan"| BackHint["Hien #hint bang opacity (min-h co dinh, CLS=0)"]

    ArmClose -->|"Owner cham Dock / click Mo ngay"| CancelClose["Huy timer close ngay lap tuc"]
    ResultState -->|"Owner click Ve News / Thu lai"| CancelClose
    CancelClose --> OpeningState["data-state='opening' (0ms phan hoi: 'Dang mo News...')"]
    OpeningState --> NewsHome["Chuyen tiep vao /news (khop NewsFlowLoader hoac da prefetch)"]
```

*Lưu ý skill `design-doc-mermaid`: kiểm tra cú pháp hai sơ đồ trên bằng `extract_mermaid.py` sau khi ghi file.*

### 3.3 Ngân sách Thời gian & Thuộc tính GPU

| Giai đoạn | Thời lượng (`ms`) | Easing | Thuộc tính được phép animate |
|---|---|---|---|
| `pending → playing` | `0ms` | — | Không đổi kích thước/toạ độ (`5rem` cố định) |
| `playing` halo breath & signature | `520–650ms` (max `+180ms` grace nếu Suspense đang stream) | `cubic-bezier(0.22, 1, 0.36, 1)` | `transform`, `opacity` |
| `exiting/flight` | `540ms` (giải phóng `theme-color` tại `+220ms`, bật `handoff` tại `+450ms`) | `cubic-bezier(0.22, 1, 0.36, 1)` | `transform: translate3d(...) scale(...)`, `opacity` |
| `exiting/fade` (`reduced-motion`) | `350ms` hold + `80ms` fade | `ease-out` | `opacity` |
| Share medallion cross-scale | `260ms` | `cubic-bezier(0.22, 1, 0.36, 1)` | `transform: scale(...)`, `opacity` |
| Share hint reveal (`isCloseBlocked`) | `200ms` | `ease-out` | `opacity` (khung `min-h-5` cố định → `CLS = 0`) |

---

## 4. Kế hoạch Chia 4 Batch Triển Khai Độc Lập

### Batch 1 — Brand Asset Registry & Welcome Splash Zero-Blink Flight

- **Files chạm:**
  - Tạo mới `lib/pwa/brand-assets.ts` (`NEWS_BRAND_ICON_SRC`, `NEWS_BRAND_ICON_512_SRC`, `NEWS_BRAND_ICON_SRCSET`, `CUSTOM_WELCOME_EMBLEM_SRC`).
  - `components/news/NewsLogo.tsx` (re-export `NEWS_BRAND_ICON_SRC` giữ nguyên import cũ, dùng `NEWS_BRAND_ICON_SRCSET`).
  - `components/pwa/pwa-welcome-init.ts` (giữ nguyên contract `WELCOME_SEEN_KEY`, `WELCOME_THEME_COLOR = "#ffffff"`, bỏ qua `/share` và `/share/quick`).
  - `components/pwa/PwaWelcomeSplash.tsx` (thêm `WELCOME_TARGET_GRACE_MS = 180`, `WELCOME_THEME_RELEASE_MS = 220`, `WELCOME_HANDOFF_LEAD_MS = 90`, `MutationObserver` chờ target từ `NewsFlowLoader`, lớp `.welcome-splash-halo`, lý do `eslint-disable`, giữ Cognitive Complexity `<= 15`).
  - `app/styles/welcome.css` (chuyển sang `rem`, đồng bộ tâm `pending`/`playing`, thêm `html[data-pwa-welcome="handoff"] [data-splash-target]` và `.welcome-splash-halo`).
  - `components/news/NewsSkeletons.tsx` & `components/roadmap/PublicationHome.tsx` (`data-news-flow-loader=""`, `srcSet`, lý do `eslint-disable`).
- **Tests:** `tests/unit/pwa-welcome-splash.test.tsx` (giữ pass toàn bộ 9 case hiện hữu + thêm case: `handoff` 90ms cuối, gỡ `theme-color` sớm ở 220ms, và `MutationObserver` bắt `[data-splash-target]` trong khoảng grace 180ms khi có `[data-news-flow-loader]`).

### Batch 2 — Next.js `/share` ThemeColor Fix, Smart Auto-Close, Zero-CLS & Home Prefetch Bridge

- **Files chạm:**
  - `app/(news)/share/page.tsx` (`viewport.themeColor` sửa từ `#08080a` sang `#ffffff`).
  - `components/news/ShareTargetClient.tsx`:
    - `size-[76px]` → `size-19`, thêm `srcSet` từ `lib/pwa/brand-assets.ts`, thêm lý do `eslint-disable`.
    - Gọi `router.prefetch(NEWS_PATH)` khi mount.
    - Dùng `<Button asChild>` bọc `<Link href={NEWS_PATH}>`.
    - Smart Auto-Close: mọi `onPointerDown` / `onKeyDown` trên Dock hoặc click nút điều hướng đều huỷ timer `window.close()`.
    - Trạng thái `isOpening`: đổi chữ nút/tiêu đề thành `"Đang mở News…"` ngay tại `0ms` và giữ nhịp medallion để chuyển mượt vào `/news`.
    - Slot dòng phụ cuối dock luôn giữ `min-h-5` với `opacity` transition (`CLS = 0`).
    - Cross-scale GPU giữa ảnh emblem và `Check` / `AlertCircle`.
  - `app/styles/globals.css` (vùng `.share-*` từ dòng `1265`: thêm class `.share-medallion-layer` và `data-opening="true"`).
- **Tests:** `tests/unit/news-share-target.test.tsx` (giữ pass 11 case cũ + test `router.prefetch`, test tương tác huỷ `window.close()`, test trạng thái `opening`, test hint không làm thay đổi chiều cao slot).

### Batch 3 — `public/sw.js` Quick Share Visual/Copy Parity & Smooth `"Mở ngay"` Exit

- **Files chạm:**
  - `public/sw.js` (chỉ chỉnh phần HTML/CSS/inline script trong `renderSharePage`, **giữ nguyên tuyệt đối** `handleQuickShare`, `enqueueSave`, `flushQueue`, `IndexedDB` `crisne-share`, `Background Sync` `crisne-share-retry`, và rule không cache `/news` hay `/api/*`):
    - Đồng bộ copy `saved` cho TikTok với `lib/news/share-preview.ts` (`"Đã thêm vào hàng đợi · Quay lại TikTok được ngay"`).
    - Cross-scale GPU trong `.medallion` cho `.mark`, `.ok`, `.wait`, `.bad` (bỏ `display: none/block`).
    - Cố định chiều cao `#hint` (`min-height: 1.25rem; opacity: 0 -> 1`).
    - Huỷ `closeTimer` / `hintTimer` ngay khi user chạm Dock hoặc click `#open` / `#login`.
    - Click `#open` kích hoạt `body[data-state="opening"]` + `"Đang mở News…"` ở `0ms`.
    - Dùng `srcset="/pwa-icon-192.png?v=5 1x, /pwa-icon-512.png?v=5 2x"` cho `.mark`.
- **Tests:** `tests/unit/pwa-share-sw.test.ts` & `tests/unit/pwa-manifest.test.ts` (giữ pass toàn bộ case hiện tại + verify copy TikTok đồng bộ, không có cache `/news` hay `/api/*`, và cơ chế huỷ timer / trạng thái `opening`).

### Batch 4 — Sync `cris-code-intel`, Cập nhật Manual Test & Chốt CI Gate

- **Files chạm:**
  - `.agents/skills/cris-code-intel/data/cris-workspace-map.json` (cập nhật mô tả Chặng 2 & Chặng 7 của `FLOW_NEWS_PWA_SHARE_TARGET`).
  - `tests/manual/pwa-welcome-splash.md` (bổ sung kiểm thử `handoff` 0-blink, grace 180ms với `NewsFlowLoader`, và bảng checklist Share → Home `S1–S4`).
  - `.handoff/PLAN-pwa-welcome-and-share-polish.md` & `.handoff/BACKLOG.md` (cập nhật trạng thái sau khi hoàn thành).
  - `.handoff/doctor/baseline.json` (chỉ chạy `yarn doctor --update-baseline` nếu giảm finding cũ và `0` finding mới).

---

## 5. Ràng buộc Bất biến & Verification Gate

### 5.1 Bất biến không được phép phá vỡ

1. `PwaWelcomeSplash` không bao giờ chạy trên `/share` hoặc `/share/quick`.
2. `public/sw.js` không bao giờ cache HTML `/news` hay response `/api/*`; giữ nguyên `waitUntil`, IndexedDB `crisne-share` và Background Sync `crisne-share-retry`.
3. Middleware chỉ miễn auth cho redirect `POST /share/quick`; `GET /share` và `GET /share/quick/status` vẫn bắt buộc quyền `Owner` (`ADR-0019`).
4. Không đụng tới Cris AI (`/portfolio`, `components/floating-bot/**`) hay 2 service Python.

### 5.2 Lệnh Verification Gate khi thực thi code

- `yarn tsc --noEmit -p .`
- `yarn lint`
- `yarn test`
- `yarn build`
- `yarn doctor --check`
- `yarn intel status`
- `yarn agents:sync --check`
- **Playwright headless rAF telemetry** (`375×812`, light/dark + `reducedMotion`): đo toạ độ tâm emblem liên tục qua `pending → playing → handoff → [data-splash-target]` (độ lệch `<= 1px`, không có frame `0` logo hoặc `2` logo full opacity) và kiểm tra `CLS = 0` trên `/share`.
