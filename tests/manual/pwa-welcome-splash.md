# Kịch bản kiểm thử: PWA Welcome splash, logo bay về header (Option B)

Phạm vi: màn Welcome khi mở PWA (standalone, mỗi session một lần) hoặc xem trước bằng `?welcome=1`. Logo cat-ear đứng yên ở tâm từ màn pending tới Welcome, lúc thoát bay vào logo `NewsLogo` trên header `/news`; không có đích thì mờ dần tại chỗ. Code: `components/pwa/PwaWelcomeSplash.tsx`, `app/styles/welcome.css`, `components/news/NewsLogo.tsx` (`data-splash-target`), `app/manifest.ts` (`start_url: "/news"`, `id: "/"`). Spec: `.handoff/specs/TASK-pwa-splash-flight-001.md`.

## Chuẩn bị

1. `preview_start next-dev` (cổng 3334, Owner nhờ `DEV_OWNER_BYPASS=true`).
2. Đo bằng Playwright headless, không dùng browser pane khi pane đang ẩn: pane ẩn thì trang không chạy khung hình, animation đứng ở `currentTime = 0` và số đo sai.
3. Ghi vị trí logo mỗi khung bằng `page.addInitScript` + `requestAnimationFrame` (tâm và chiều cao của `.welcome-splash-bouncer` và `[data-splash-target]`, opacity của `.welcome-splash-backdrop`).
4. Viewport `375×812`. Trước mỗi case đặt rõ `page.emulateMedia({ reducedMotion })`, vì Playwright MCP giữ cờ này giữa các lượt.

## Case

| # | Thao tác | Kỳ vọng |
|---|---|---|
| W1 | Mở `/news?welcome=1` | Màn pending có logo ở tâm; khi Welcome mount logo không xê dịch; aura, một vòng ring, slogan 2 dòng, `CRISNE`, footer `@năm` hiện lần lượt |
| W2 | Chờ tự thoát ở W1 | ~1000ms sau khi mount sang `exiting` với `data-exit="flight"`; logo bay và thu nhỏ, chạm đúng tâm và chiều cao logo header ở ~660ms rồi splash bị gỡ; logo header `opacity: 0` suốt lúc splash còn, lên `1` ngay khung sau; không lúc nào có 2 logo |
| W3 | Mở `/?welcome=1` (header là mascot, không có `[data-splash-target]`) | `data-exit="fade"`, logo mờ tại chỗ, splash gỡ sau ~660ms, không có lỗi nào từ splash |
| W4 | `reducedMotion: 'reduce'`, mở `/news?welcome=1` | Giữ ~450ms, thoát ~80ms, `data-exit="fade"`, không bay, không aura/ring |
| W5 | Site ở dark mode, mở `/news?welcome=1` | Splash vẫn nền sáng `#f7f7f5` (khớp OS splash), không nháy sáng → tối ở màn pending |
| W6 | Android thật: gỡ PWA cũ hoặc để Chrome cập nhật, mở app từ icon | App mở vào `/news`, Welcome bay về logo header; vẫn là cùng app (không tạo icon thứ hai) nhờ `id: "/"` |
| W7 | Android thật: share một link từ TikTok/Chrome vào "Crisne News" | Share target `/share` vẫn nhận link như trước |

## Lần chạy 2026-11-29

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
