# Design system

Quy ước UI cho code mới của `crisne-website`. Skill `cris-doctor` bắt các rule có mã `DS-*` (mức `nit`, CI chỉ báo trong report, không chặn). Code cũ đã nằm trong baseline; sửa file nào thì dọn luôn finding của file đó.

## Nguồn token

| Thứ | Ở đâu |
|---|---|
| Token màu, font, radius, Lesson Status (`--status-*`), Editorial (`--editorial-*`), Callout (`--callout-*`) và Cbot (`--abot-*`) toàn site (light/dark) | `app/styles/globals.css`: `@theme inline`, `:root`, `.dark` (Tailwind v4, không có `tailwind.config`) |
| Hằng màu thương hiệu cho PWA manifest, `themeColor` và route sinh ảnh OG/icon | `lib/design/brand-tokens.ts` (`BRAND_TOKENS`) |
| Quy tắc bố cục editorial & preset Apple Light/Dark | `app/styles/roadmap-theme.css` và `app/styles/apple-theme.css` |
| Lớp layout dùng chung (`section-padding`, `section-container`…) | `app/styles/spacing.css` |
| Primitive UI | `components/ui/*.tsx`, sinh bằng shadcn (style `base-nova`, `components.json`) |
| Icon | `lucide-react` |

Tài liệu gốc: [Tailwind CSS v4: Theme variables](https://tailwindcss.com/docs/theme), [shadcn/ui: Theming](https://ui.shadcn.com/docs/theming).

## Theme roadmap và news (Figma mặc định + Brand options)

Nút "Tùy chọn" (…) ở header trang chủ, trang topic/lesson (`LectureShell`) và `/news` cho chọn theme.

- Lựa chọn lưu trong localStorage key `design` (`hooks/use-design.ts`), gắn `data-design="<theme>"` lên `<html>` (mặc định `default` = **Figma** thì không gắn). Đây là setting riêng, tách khỏi light/dark của `theme-provider`.
- Theme mặc định (`.roadmap-theme` trong `app/styles/roadmap-theme.css`) áp hệ **Figma** trên bố cục giấy nổi 90/9/1 (`#f7f7f5` desk → `#ffffff` sheet, `#000000` primary/ink, `#1ea64a` / `#157a36` rail/accent; Dark: `#050505` → `#121214`, `#dceeb1` accent).
- Mỗi theme thay thế là một file `app/styles/<theme>-theme.css`, chỉ ghi đè token trong `.roadmap-theme`. Abot widget (`AbotMascot` và khung chat) cùng `/portfolio` không đổi theo.
- Chỗ nào lệch so với file nguồn thì có comment `repo:` trong CSS: contrast chữ nhỏ ≥ 4.5:1, giữ token trạng thái Lesson theo ADR-0010, giữ màu lỗi khi nguồn không có màu semantic.
- Màu mới cho theme thêm vào file theme, không viết hex trong component (`DS-RAW-COLOR` vẫn áp dụng).

| Theme | Nguồn token | Light/dark | Ghi chú |
|---|---|---|---|
| Apple (Mặc định đang bật) | [getdesign.md/apple/design-md](https://getdesign.md/apple/design-md) + dark pair đạt WCAG AA | Light & Dark | Light `#ffffff` / `#1d1d1f` / `#0066cc`, Dark `#09090b` / `#f5f5f7` / `#4da3ff` |
| Figma (Base `.roadmap-theme`) | [getdesign.md/figma/design-md](https://getdesign.md/figma/design-md) | Light & Dark | `#f7f7f5` / `#000000`, rail `#1ea64a` (`#157a36` chữ nhỏ), Dark `#050505` / `#dceeb1` |

Các nguồn trích xuất bên thứ ba không phải tài liệu chính thức của từng hãng.

## Rule

| Mã | Rule | Cách đúng |
|---|---|---|
| `DS-RAW-COLOR` | Không dùng màu viết cứng: hex/`rgb()`/`hsl()`/`oklch()` trong tsx, giá trị tuỳ ý `[#…]`, hay màu palette thô của Tailwind (`bg-rose-500`, `text-sky-600`…) | Dùng token: `bg-background`, `text-muted-foreground`, `text-destructive`, `bg-[var(--status-learning-bg)]`. Thiếu màu thì thêm token vào `:root` và `.dark` (hoặc `.roadmap-theme`) |
| `DS-DARK-VARIANT` | Không viết `dark:` trong component | Token đã có giá trị cho `.dark`. Ngoại lệ: `dark:prose-invert` |
| `DS-ARBITRARY-VALUE` | Không dùng cỡ chữ, spacing, z-index tuỳ ý (`text-[0.8125rem]`, `p-[7px]`, `z-[60]`) | Dùng thang Tailwind. Cần cỡ mới thì khai báo theme variable (`--text-*`, `--spacing-*`) trong `@theme` của `globals.css` rồi dùng như class thường |
| `DS-RAW-BUTTON` | Không dùng `<button>` thô | `<Button>` từ `@/components/ui/button`. Thiếu kiểu thì thêm `variant`/`size` vào `buttonVariants` (cva) thay vì tự viết class |
| `DS-STATIC-INLINE-STYLE` | `style={{…}}` chỉ cho giá trị tính lúc runtime (AGENTS.md) | Giá trị cố định chuyển sang class Tailwind |
| `DS-ICON-LIB` | Chỉ một bộ icon | `lucide-react`; không thêm `react-icons`, `@heroicons/*`, `@tabler/icons-react`, `@radix-ui/react-icons`, `@phosphor-icons/*` |

## Ngoại lệ

- `components/ui/*.tsx` (primitive shadcn ở cấp đầu thư mục): giữ nguyên như CLI sinh ra, doctor không quét. Thư mục con như `components/ui/editor/**` vẫn bị quét.
- `opengraph-image.tsx`, `icon.tsx`, `apple-icon.tsx`, `twitter-image.tsx`: `ImageResponse` chỉ nhận inline style và màu cụ thể.
- Màu cụ thể trong thuộc tính SVG (`fill`, `stroke`, `stopColor`, `floodColor`), ví dụ logo thương hiệu, và `themeColor` của viewport (meta tag, không đọc được CSS variable).

## Không có check tự động (review tay)

- Contrast chữ thường ≥ 4.5:1, chữ lớn ≥ 3:1 ở cả light và dark.
- Trạng thái không chỉ phân biệt bằng màu: có icon hoặc nhãn đi kèm (ví dụ trạng thái Lesson theo ADR-0010).
- Nút chỉ có icon phải có `aria-label`.

## Skill UI

- **UI skills (`baseline-ui`, `improve-ui`, `fixing-accessibility`, `fixing-motion-performance`, `fixing-metadata`, `create-design-md`):** nguồn [ibelick/ui-skills](https://github.com/ibelick/ui-skills) (MIT), cập nhật bằng `npx skills update`. Rule của repo và file này thắng khi mâu thuẫn:
  - `baseline-ui`: animation JS dùng thư viện repo đang chọn (`.handoff/PLAN-brand-design-system-unification.md` giữ `framer-motion`, bỏ `motion`), không theo rule `motion/react`. Tracking, gradient, shadow của theme roadmap/news (`app/styles/*-theme.css`) theo file nguồn của theme, không bị coi là vi phạm.
  - `improve-ui`: ghi plan vào `.handoff/` theo quy ước handoff, không tạo `design-plans/` ở gốc repo.
  - `create-design-md`: lệnh `npx @google/design.md` tải package từ npm, hỏi user trước khi chạy.
- **`gemini-frontend-design`:** nguồn [google-gemini/demolab](https://github.com/google-gemini/demolab) (Apache-2.0), cập nhật bằng `npx skills update` (chỉ Antigravity nạp; Claude Code loại trừ qua `.agents/adapter/skills.json`). Rule của repo và file này thắng khi mâu thuẫn:
  - Token, typography, button & icon: giữ hệ token ở `app/styles/globals.css` và `app/styles/*-theme.css`, dùng `<Button>` và `lucide-react`, tuân thủ `DS-*` của `cris-doctor`; không tự tạo palette, font pairing mới hay arbitrary Tailwind class khi sửa/mở rộng UI hiện có (trừ trang demo tách độc lập theo yêu cầu rõ của user).
  - Animation & imagery: JS animation giữ `framer-motion`; không tự tạo ảnh trang trí vào `public/` cho các view vận hành (Abot, dashboard, reader) nếu không được yêu cầu.
  - Trang nội dung (`/news`, bài học): giữ quy tắc mở thẳng vào nội dung (không thêm marketing hero banner) và tránh eyebrow/chip trang trí thừa, vẫn giữ semantic status/provenance badge theo file này.
