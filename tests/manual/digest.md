# Kịch bản test thủ công: `/digest` — Ôn nhẩm một tay (`TASK-digest-one-hand-01`)

> Theo `AGENTS.md` và `tests/manual/README.md`: chỉ ghi `Pass` cho phần đã thực sự chạy trên môi trường tương ứng.

## Lần chạy gần nhất

- **Ngày:** 2026-12-16
- **Commit:** `67d1bde` (chưa commit, nhánh `codex/digest-one-hand`)
- **Môi trường:** Worktree cục bộ (Node `v22.18.0`, không có `.env`, kiểm thử tự động jsdom + SQLite test DB + `axe-core` không kiểm màu tương phản thật)
- **Tóm tắt:** D1–D7 có kiểm thử tự động Vitest/jsdom/route DB/axe-core (`Pass`); **kiểm thử trình duyệt thực, thiết bị di động thật (320/390/430, PWA iOS, Chrome Android), VoiceOver/TalkBack và luồng Quiz/LLM live đang ở trạng thái `Chưa chạy`**.

## Bảng kịch bản

| ID | Kịch bản (theo Plan mục 5) | Tự động (Vitest / jsdom / SQLite) | Thủ công / Thiết bị thật | Ghi chú |
|---|---|---|---|---|
| D1 | Từ Home, tay trái rồi tay phải: ≤ 2 chạm tới câu nhẩm, hoàn tất 3 bài bằng nút thuần và vuốt | `Pass` (`digest-workspace-and-swipe.test.tsx`, `roadmap-lecture-layout.test.tsx`) | `Chưa chạy` | Cần thử tay trái/phải thực tế trên điện thoại không hướng dẫn trước, ghi số lần chạm/vuốt nhầm |
| D2 | 10 lần cuộn dọc/chéo, vuốt từ mép (≤ 24px), kéo ngược (< 20%), đa chạm, không nhảy reveal khi vuốt nhanh liên tiếp | `Pass` (`use-digest-swipe` & `digest-reducer-and-storage.test.ts`) | `Chưa chạy` | Cần kiểm tra xung đột cử chỉ Back/Forward cạnh màn hình trên iOS Safari PWA & Chrome Android |
| D3 | Để sau tất cả, hoàn tác ở bài cuối, mở lại (không trùng ID, không lặp, không ghi DB) | `Pass` (`digest-workspace-and-swipe.test.tsx`, `digest-reducer-and-storage.test.ts`) | `Chưa chạy` | Kiểm tra bổ sung giữ phiên khi chuyển qua Reader và quay lại bằng nút Back trên PWA |
| D4 | Responsive 320, 390, 430 CSS px, xoay ngang, zoom 200%, tiêu đề dài, code, dark mode, bàn phím | `Chưa chạy` | `Chưa chạy` | Cần Playwright / thiết bị thật có dev server và `.env` |
| D5 | Accessibility: VoiceOver/TalkBack, bàn phím desktop (Tab/Enter/Space/Escape), `prefers-reduced-motion`, `axe-core` | `Pass` (`axe-core` + `Escape` + focus + `aria-live` + reduced motion trong jsdom) | `Chưa chạy` | `color-contrast` tắt trong jsdom; cần kiểm bằng VoiceOver/TalkBack thật |
| D6 | Mất mạng, refresh, logout, đổi Owner, Visitor, link công khai/sitemap, reserved slug `digest` | `Pass` (`digest-page-and-queries.test.ts`, `digest-reserved-slug.test.ts`, `topic-scoped-urls.test.ts`) | `Chưa chạy` | Cần kiểm tra hai tab / logout OAuth thật |
| D7 | Quiz 1/3, 2/3, hủy, hết TTL, gửi hai lần qua Lesson Reader đúng Topic khi trùng tên bài | `Pass` một phần (link đúng `/[topicSlug]/[lessonSlug]` khi trùng tên bài) | `Chưa chạy` | Cần dịch vụ Python `roadmap-rag-assistant` & LLM thật |
