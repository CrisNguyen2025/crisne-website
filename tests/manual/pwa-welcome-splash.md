# Kịch bản kiểm thử: PWA Welcome splash Dark Obsidian (`CGent`)

Phạm vi: màn Welcome khi mở PWA `CGent` (standalone, mỗi session một lần) hoặc xem trước bằng `?welcome=1`. Welcome nối tiếp trực tiếp màn splash tối của Android/iOS (`background_color: "#07080C"`, `theme_color: "#07080C"`): hiển thị nền tối `#07080C` kèm hào quang radial tĩnh (compositor-only, không dùng `filter: blur()`), vẽ ngay vector `CGentMark` 80×80 ở chính giữa khung đầu (0ms network/decode drop) cùng chữ ký đáy `from CGent`, giữ 650ms rồi bay FLIP bằng `translate3d(...) scale(...)` vào `[data-splash-target]` trên header (`NewsLogo` hoặc `PublicationHome`); không có đích trên trang (ví dụ `/login?welcome=1`) thì mờ dần tại chỗ (`fade`). Script pre-paint là thẻ `<script>` inline trong `<head>`, chạy trước lần paint đầu, đặt `html[data-pwa-welcome="pending"]` và chèn meta `theme-color` `#07080C` tạm (`data-pwa-welcome-theme`) cho tới khi splash đóng. Code: `components/pwa/pwa-welcome-init.ts`, `components/pwa/PwaWelcomeSplash.tsx`, `components/ui/cgent-logo.tsx`, `app/styles/welcome.css`, `app/layout.tsx`, `public/pwa-icon-*.png`, `app/manifest.ts`.

## Chuẩn bị

1. Server dev cổng `3334` (`DEV_OWNER_BYPASS=true`).
2. Đo bằng Playwright headless, không dùng browser pane khi pane đang ẩn.
3. Ghi vị trí logo mỗi khung bằng `page.addInitScript` + `requestAnimationFrame` (tâm và chiều cao của `.welcome-splash-bouncer` và `[data-splash-target]`, opacity của `.welcome-splash-backdrop`).
4. Viewport `390×844` hoặc `375×812`. Trước mỗi case đặt rõ `page.emulateMedia({ reducedMotion })`.

## Case

| # | Thao tác | Kỳ vọng |
|---|---|---|
| W1 | Mở `/news?welcome=1` | Khung `requestAnimationFrame` đầu tiên đã có `html[data-pwa-welcome="pending"]`, nền `#07080C` (không lóe trắng), và meta `theme-color` `#07080C` đứng đầu `<head>`. Logo vector `CGentMark` hiển thị sắc nét ngay khung 1 ở `(50vw, 50vh)` cỡ `80×80`, khớp overlay `pending`; đáy có `from` + `CGent` |
| W2 | Chờ tự thoát ở W1 | Sau ~650ms chuyển sang `exiting` với `data-exit="flight"`; mọi phép đo `getBoundingClientRect()` được gom trước khi ghi style; logo bay bằng `translate3d(...) scale(...)` (`cubic-bezier(0.22, 1, 0.36, 1)`) chạm tâm logo header; `[data-splash-target]` giữ `opacity: 0` cho tới lúc gỡ splash; meta tạm `data-pwa-welcome-theme` được gỡ sạch khi đóng |
| W3 | Mở `/login?welcome=1` (không có `[data-splash-target]`) | `data-exit="fade"`, logo mờ dần tại chỗ trên nền `#07080C`, splash gỡ sạch |
| W4 | `reducedMotion: 'reduce'`, mở `/news?welcome=1` | Giữ ~350ms, thoát ~80ms, `data-exit="fade"`, `will-change: auto`, không bay |
| W5 | `colorScheme: 'light'` và `'dark'`, mở `/news?welcome=1` | Cả hai chế độ đều giữ nền tối `#07080C` và meta tạm `#07080C` đứng đầu `<head>` cho tới khi splash đóng |
| W6 | Android thật: cài PWA `CGent` (icon `?v=6`), mở app từ icon | Icon launcher tròn sắc nét (`any`) hoặc full-bleed `#07080C` (`maskable`); status bar giữ `#07080C` xuyên suốt từ splash OS sang Welcome tới khi chạm header |
| W7 | Android thật: share một link từ TikTok/Chrome vào "CGent" | Share target `/share/quick` (`public/sw.js`) trả trang mini-HTML nền tối `#07080C` (`<title>Lưu vào CGent</title>`), lưu ngay không hiện splash |
