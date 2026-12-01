# Kịch bản kiểm thử: PWA Welcome splash tối giản (Option A)

Phạm vi: màn Welcome khi mở PWA (standalone, mỗi session một lần) hoặc xem trước bằng `?welcome=1`. Welcome là phần nối tiếp splash của Android: vẽ lại đúng logo cat-ear, cùng cỡ, cùng chỗ, giữ 300ms rồi bay vào logo `NewsLogo` trên header `/news`; không có đích thì mờ dần tại chỗ. Không còn aura, ring, slogan, footer. Script pre-paint là thẻ `<script>` inline trong `<head>`, chạy trước lần paint đầu, và chèn meta `theme-color` `#f7f7f5` tạm cho tới khi splash đóng. Code: `components/pwa/pwa-welcome-init.ts`, `components/pwa/PwaWelcomeSplash.tsx`, `app/styles/welcome.css`, `app/layout.tsx`, `public/pwa-icon-*.png`, `app/manifest.ts`. Spec: `.handoff/specs/TASK-pwa-splash-minimal-001.md` (thay Option B ở `.handoff/specs/TASK-pwa-splash-flight-001.md`).

## Chuẩn bị

1. `preview_start dev` (cổng 3334, Owner nhờ `DEV_OWNER_BYPASS=true`). Không dùng `dev-local` khi `dev.db` thiếu bảng: `/news` trả 500 và splash không mount.
2. Đo bằng Playwright headless, không dùng browser pane khi pane đang ẩn: pane ẩn thì trang không chạy khung hình, animation đứng ở `currentTime = 0` và số đo sai.
3. Ghi vị trí logo mỗi khung bằng `page.addInitScript` + `requestAnimationFrame` (tâm và chiều cao của `.welcome-splash-bouncer` và `[data-splash-target]`, opacity của `.welcome-splash-backdrop`).
4. Viewport `375×812`. Trước mỗi case đặt rõ `page.emulateMedia({ reducedMotion })`, vì Playwright MCP giữ cờ này giữa các lượt.

## Case

| # | Thao tác | Kỳ vọng |
|---|---|---|
| W1 | Mở `/news?welcome=1` | Khung `requestAnimationFrame` đầu tiên đã có `html[data-pwa-welcome="pending"]` và meta `theme-color` `#f7f7f5` đứng đầu `<head>` (không có khung nào lộ `/news`). Logo không xê dịch từ pending sang Welcome; tâm ở `(50vw, 50vh − 12px)`, cao `--welcome-logo-h`. Welcome chỉ có logo |
| W2 | Chờ tự thoát ở W1 | ~300ms sau khi mount sang `exiting` với `data-exit="flight"`; logo chạm đúng tâm và chiều cao logo header, splash gỡ sau ~660ms; logo header `opacity: 0` suốt lúc splash còn; không lúc nào có 2 logo. Meta tạm còn tới lúc gỡ splash, gỡ xong chỉ còn meta của trang |
| W3 | Mở `/?welcome=1` (không có `[data-splash-target]`) | `data-exit="fade"`, logo mờ tại chỗ, splash gỡ sau ~660ms |
| W4 | `reducedMotion: 'reduce'`, mở `/news?welcome=1` | Giữ ~300ms, thoát ~80ms, `data-exit="fade"`, không bay |
| W5 | `colorScheme: 'dark'`, mở `/news?welcome=1` | Splash vẫn nền sáng `#f7f7f5`; meta tạm `#f7f7f5` đứng trước meta dark `#050505` cho tới khi splash đóng |
| W6 | Android thật: cài lại PWA (icon `?v=3`), mở app từ icon | Icon launcher và icon splash nền phẳng, không còn vòng tròn quanh logo. Status bar giữ màu `#f7f7f5` từ splash Android tới khi logo chạm header. App mở vào `/news`, vẫn là cùng app nhờ `id: "/"` |
| W7 | Android thật: share một link từ TikTok/Chrome vào "Crisne News" | Share target `/share` vẫn nhận link như trước, không có splash |
| W8 | Android thật: quay màn hình lúc cold start, so khung cuối của splash Android với khung đầu của Welcome | Logo trùng cỡ và vị trí (lệch ≤ 2px). Lệch thì chỉnh `--welcome-logo-w` và `--welcome-bar-offset` ở `app/styles/welcome.css`, ghi số đo vào đây |

## Lần chạy 2026-12-01 (Option A)

- Commit: chưa commit, trên `eb9836b`. Môi trường: `dev` local (cổng 3334), Playwright MCP headless Chromium, viewport `375×812`. Không dùng LLM.

| # | Kết quả | Ghi chú |
|---|---|---|
| W1 | Pass | Khung đầu (~10ms): `pending`, meta `#f7f7f5` có `data-pwa-welcome-theme`. Tâm logo suốt `playing` chỉ một giá trị `(183.5, 394)`, cao 91.7px (`812/2 − 12 = 394`). Top logo 348.2px trùng vị trí ảnh nền của overlay pending tính theo CSS. Ảnh chụp chỉ có logo trên nền `#f7f7f5` |
| W2 | Pass | `exiting/flight` ~310ms sau `playing`; khung cuối logo `(28, 24)` cao 20px = đích; gỡ splash 667ms sau `exiting`; logo header `opacity` 0 → 1 đúng khung gỡ. Meta tạm còn tới 1046ms (lúc gỡ), sau đó còn 2 meta của trang |
| W3 | Pass | `exiting/fade`, gỡ 665ms sau `exiting` |
| W4 | Pass | `exiting/fade` ~310ms sau `playing`, gỡ 84ms sau đó |
| W5 | Pass | Dark: meta tạm giữ tới 1048ms, flight như W2 |
| W6 | Chưa chạy | Cần Android thật sau khi deploy |
| W7 | Chưa chạy | Cần Android thật |
| W8 | Chưa chạy | Cần Android thật; giá trị hiện tại là ước lượng (`--welcome-logo-w: 110px`, `--welcome-bar-offset: 12px`) |

### Lỗi tìm thấy (Option A)

1. Meta `theme-color` tạm bị gỡ ngay lúc hydrate (~90ms): lần render hydrate của `useSyncExternalStore` dùng snapshot server (`false`), nhánh ẩn gọi hàm dọn và gỡ luôn meta. Đã sửa trước khi commit: tách `removeWelcomeThemeColor()`, chỉ gọi khi splash đóng. Test: `tests/unit/pwa-welcome-splash.test.tsx` "plays once on standalone PWA cold start…" (jsdom không hydrate nên lỗi này chỉ thấy bằng Playwright, xem W2).

## Lần chạy 2026-11-29 (Option B, đã được thay bởi lần chạy 2026-12-01)

Các case W1–W5 dưới đây đo theo kịch bản Option B cũ (slogan, aura, giữ 1000ms).

- Commit: chưa commit, trên `46db8fe` (nhánh `feat/pwa-splash-flight`). Môi trường: `next-dev` local, Playwright MCP headless Chromium, viewport `375×812`. Không dùng LLM.

| # | Kết quả | Ghi chú |
|---|---|---|
| W1 | Pass | Tâm logo trong suốt stage `playing` chỉ có một giá trị (`183.5, 406`, cao 63px). Ảnh chụp có đủ slogan, `CRISNE`, footer |
| W2 | Pass | `exiting/flight` ở ~930–1000ms. Đích `(28, 24)`, cao 20px; khung cuối logo `(28, 24)`, cao 20px, ở 649ms; khung sau splash gỡ, logo header `opacity` 0 → 1. Khoảng cách khung lớn nhất 25ms, trung bình 10ms. Màu đổi sang `rgb(0, 102, 204)` (theme Apple đang bật) khớp màu logo header |
| W3 | Pass | `playing` → `exiting/fade` ở ~970ms → gỡ ở ~1640ms. Lỗi hydration trên `/` đến từ thẻ `<script>` trong `PublicationHome`, có từ trước, không liên quan splash |
| W4 | Pass | `exiting/fade` ở ~430ms, gỡ ~90ms sau đó |
| W5 | Pass (đọc code) | Đã bỏ nền tối `#070709` mà lượt 1 của Executor thêm vào; `welcome.css` không còn selector `html.dark` nào |
| W6 | Chưa chạy | Cần máy Android thật, Owner chạy sau khi deploy |
| W7 | Chưa chạy | Cần máy Android thật |

### Hạn chế đã biết

- Ảnh chụp Playwright có thể trễ vài trăm ms so với `waitForTimeout`; muốn chắc thì đọc số liệu từ mẫu `requestAnimationFrame` thay vì nhìn ảnh.
