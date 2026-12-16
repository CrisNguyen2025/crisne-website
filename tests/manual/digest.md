# Kịch bản test thủ công: `/digest` — Ôn nhẩm một tay (`TASK-digest-one-hand-01`)

> Theo `AGENTS.md` và `tests/manual/README.md`: chỉ ghi `Pass` cho phần đã thực sự chạy trên môi trường tương ứng.

## Lần chạy 16/12/2026 · Ôn theo mục và bậc nhớ

- Nền `d2dd7e2`, nhánh `feat/digest-memory-tiers`. Giao diện và cách ghi lịch đã đổi, nên kết quả thủ công cũ của D4, D8, D9 không còn áp dụng.
- Đã soi ảnh tĩnh: HTML do component thật render trong jsdom, CSS biên dịch từ `globals.css`, chụp bằng Chrome headless ở 320×568, 390×844, 844×390, 1280×800 và nền tối 390×844. Tìm ra và sửa hai lỗi: nút chính nằm dưới mép màn hình ở 320×568, dấu chấm thừa trong câu "Bạn chọn". Cách này không kiểm được vuốt, chuyển động, font thật và DB.
- D11–D14 `Chưa chạy`: macOS chặn tiến trình xem trước đọc thư mục Desktop.

## Lần chạy 16/12/2026 · Digest A/B/C

- Nền `0595ec9` trên main, thay đổi chưa commit. Chrome headless qua Playwright, Next.js dev webpack, SQLite tạm riêng, 9 câu trên 3 Lesson giả lập. Dùng GET/PUT Owner cục bộ để tạo và xác minh bộ câu. Không dùng LLM hay dữ liệu thật.
- Lần đầu kiểm tra D8 đạt. D9 từng hết thời gian chờ khi vuốt bắt đầu ở đoạn chữ. Chrome chuyển pointer capture từ đoạn chữ lên vùng thẻ. Đã sửa trên workspace để chỉ hủy khi mất capture thật, khóa bằng `handles touch capture loss on %s` trong `tests/unit/digest-workspace-and-swipe.test.tsx`. Chạy lại D9 đạt.
- Lần cuối chạy lại D8 và D9 sau khi tách Luyện lại khỏi Hoàn tác. D8 trả lời đúng, reload câu đầu, luyện lại với lựa chọn sai rồi hoàn tất vẫn đúng 3/3. Test `resumes a choice without storing any question text and drops a revised question` kiểm thêm trường hợp sai trước rồi đúng sau.
- D4 đã kiểm chiều rộng và xoay ngang qua viewport giả lập cho A/B/C. Chưa thử zoom 200%, iOS PWA, Android thật, thao tác tay trái/phải, VoiceOver/TalkBack, OAuth và Quiz live.

## Lần chạy trước · P1

- **Ngày:** 2026-12-16
- **Commit:** `67d1bde` (chưa commit, nhánh `codex/digest-one-hand`)
- **Môi trường:** Worktree cục bộ (Node `v22.18.0`, không có `.env`, kiểm thử tự động jsdom + SQLite test DB + `axe-core` không kiểm màu tương phản thật)
- **Tóm tắt:** D1–D7 có kiểm thử tự động Vitest/jsdom/route DB/axe-core (`Pass`); **kiểm thử trình duyệt thực, thiết bị di động thật (320/390/430, PWA iOS, Chrome Android), VoiceOver/TalkBack và luồng Quiz/LLM live đang ở trạng thái `Chưa chạy`**.

## Bảng kịch bản

| ID | Kịch bản (theo Plan mục 5) | Tự động (Vitest / jsdom / SQLite) | Thủ công / Thiết bị thật | Ghi chú |
|---|---|---|---|---|
| D1 | Từ Home, tay trái rồi tay phải: ≤ 2 chạm tới câu nhẩm, hoàn tất 3 bài bằng nút thuần và vuốt | `Pass` (`digest-workspace.test.tsx`, `roadmap-lecture-layout.test.tsx`) | `Chưa chạy` | Cần thử tay trái/phải thực tế trên điện thoại không hướng dẫn trước, ghi số lần chạm/vuốt nhầm |
| D2 | 10 lần cuộn dọc/chéo, vuốt từ mép (≤ 24px), kéo ngược (< 20%), đa chạm, không nhảy reveal khi vuốt nhanh liên tiếp | `Pass` (`use-digest-swipe` & `digest-reducer-and-storage.test.ts`) | `Chưa chạy` | Cần kiểm tra xung đột cử chỉ Back/Forward cạnh màn hình trên iOS Safari PWA & Chrome Android |
| D3 | Để sau tất cả, hoàn tác ở bài cuối, mở lại (không trùng ID, không lặp, không ghi DB) | `Pass` (`digest-workspace.test.tsx`, `digest-reducer-and-storage.test.ts`) | `Chưa chạy` | Kiểm tra bổ sung giữ phiên khi chuyển qua Reader và quay lại bằng nút Back trên PWA |
| D4 | Responsive 320, 390, 430 CSS px, xoay ngang, zoom 200%, tiêu đề dài, code, dark mode, bàn phím | `Chưa chạy` | `Chưa chạy` | D8 đã kiểm viewport A/B/C, còn thử trên thiết bị thật và zoom |
| D5 | Accessibility: VoiceOver/TalkBack, bàn phím desktop (Tab/Enter/Space/Escape), `prefers-reduced-motion`, `axe-core` | `Pass` (`axe-core` + `Escape` + focus + `aria-live` + reduced motion trong jsdom) | `Chưa chạy` | `color-contrast` tắt trong jsdom; cần kiểm bằng VoiceOver/TalkBack thật |
| D6 | Mất mạng, refresh, logout, đổi Owner, Visitor, link công khai/sitemap, reserved slug `digest` | `Pass` (`digest-page-and-queries.test.ts`, `digest-reserved-slug.test.ts`, `topic-scoped-urls.test.ts`) | `Chưa chạy` | Cần kiểm tra hai tab / logout OAuth thật |
| D7 | Quiz 1/3, 2/3, hủy, hết TTL, gửi hai lần qua Lesson Reader đúng Topic khi trùng tên bài | `Pass` một phần (link đúng `/[topicSlug]/[lessonSlug]` khi trùng tên bài) | `Chưa chạy` | Cần dịch vụ Python `roadmap-rag-assistant` & LLM thật |
| D8 | Kết hợp, chọn A/B/C, mở lời giải, reload và luyện lại | Bản cũ: `Pass` Chrome 320×568, 390×844, 430×932, 844×390 với reduced motion, không tràn ngang | `Chưa chạy` | Mỗi viewport hoàn tất đúng 3/3 |
| D9 | Đổi chế độ, vuốt trái để sau, hoàn tác, phải mở lời giải, trái bị khóa, phải đi tiếp | Bản cũ: `Pass` Chrome dark mode, CDP touch bắt đầu trên chữ | `Chưa chạy` | Cần kiểm tra Back sát mép trên thiết bị |
| D10 | Mất mạng lúc xác minh lại phiên và thử tiếp tục | `Pass` Vitest với server action giả lập | `Chưa chạy` | Ẩn câu khi lỗi, khôi phục sau khi xác minh |
| D11 | Chấm Nhớ, Quên, Đoán, Khó, Dễ rồi về Hôm nay: bài rời danh sách, lịch trong DB khớp ngày ghi trên nút | `Pass` (`digest-review.test.ts`, `digest-workspace.test.tsx`) | `Chưa chạy` | Chạy trên SQLite tạm |
| D12 | Hoàn tác tới đầu phiên rồi chấm lại: DB về đúng giá trị cũ, kể cả `null` | `Pass` (`digest-review.test.ts`, `digest-workspace.test.tsx`) | `Chưa chạy` | |
| D13 | Mất mạng khi đang ghi, Thử lại hoặc tải lại trang: lịch chỉ tính một lần | `Pass` (`digest-review.test.ts`, `digest-workspace.test.tsx`) | `Chưa chạy` | |
| D14 | Đáp án có code dài và bảng ở 320, 390, ngang, desktop, sáng/tối: cuộn trong khối, không tràn trang | Ảnh tĩnh đạt | `Chưa chạy` | Cần xem thêm chuyển động bậc và vuốt để sau |
