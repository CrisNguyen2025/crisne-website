# PLAN: Publication — agent đọc nhanh link `/p/<token>` và Publish Lesson trên mobile

- **Trạng thái:** `IN_PROGRESS` (Owner duyệt 2026-12-22; Next.js đã deploy (`121ed0a`), còn PB12 trên điện thoại thật và PB15)
- **Ngày lập:** 2026-12-22 · **Cập nhật:** 2026-12-22
- **Mốc codebase đối chiếu:** `main` @ `4b269bb`
- **Phạm vi liên quan:** `knowledge-acquisition`, `roadmap-learning`, `tooling`
- **Tài liệu liên hệ:** [`ADR-0022`](../docs/adr/0022-owner-only-site-except-publication-link.md), [`ADR-0027`](../docs/adr/0027-cgent-stdio-mcp-server.md), [`ADR-0029`](../docs/adr/0029-cgent-mcp-full-domain-sync.md), [`PLAN-publication.md`](./PLAN-publication.md)

---

## 1. Mục tiêu & Ranh giới

**Mục tiêu:** Owner dán link `/p/<token>` vào chat thì agent đọc bằng một lần gọi tool, không mở browser, và có sẵn `id` để sửa tiếp bài gốc. Owner publish được Lesson ngay trên điện thoại.

**Kiểm chứng được khi:**
- Agent có MCP: một lần gọi `cgent_read_publication` trả nội dung + `targetId`.
- Agent không có MCP: `curl -H 'Accept: text/markdown' <link>` và `curl <link>.md` trả Markdown.
- Màn hình ≤ 767px, trang detail Lesson có nút **Publish** / **Copy link** / **Thu hồi**.

**Làm:** 5 phần ở mục 3.

**Không làm:**
- Publish hoặc thu hồi qua MCP. ADR-0027, 0028, 0029 đều chốt không mở quản lý Publication trên MCP; muốn làm phải có ADR mới.
- Sửa `middleware.ts`, schema, migration, service Python, dependency, ENV.
- Trang `/p/` cho Topic, snapshot, `expiresAt`.
- Conflict guard (`expectedUpdatedAt`) cho `cgent_save_lesson`.

---

## 2. Hiện trạng đã kiểm chứng

| # | Phát hiện | Căn cứ |
| :--- | :--- | :--- |
| 1 | HTTP GET thường đã đọc được nội dung link, không cần browser: `200`, 53.855 byte HTML, phần chữ trong `<main>` khoảng 2.570 ký tự, 1,0–1,6s | `curl` lên production 2026-12-22 |
| 2 | `Accept: text/markdown` vẫn trả HTML; `<link>.md` trả 404 | như trên |
| 3 | Skill `cgent` định tuyến mọi `cgent https://...` vào luồng lưu link vào `/news`, không có ngoại lệ cho link của chính site. MCP không có đường đổi token thành `id` | `~/.agents/skills/cgent/SKILL.md` luồng #2, `packages/cgent-mcp/src/instructions.ts` |
| 4 | `/robots.txt` production có hai nhóm `User-agent: *`: Cloudflare ghi `Allow: /`, app ghi `Disallow: /`. Agent tôn trọng robots có thể tự từ chối đọc | `app/robots.ts`, `curl` production |
| 5 | Publish Lesson đã có đủ (schema, API, trang `/p/`, nút) từ `e74a425`, nhưng nút chỉ hiện từ 768px. Đây là chủ ý "mobile chỉ đọc" ở `b6eed5d`, có test khoá | `components/roadmap/LessonEditorialReader.tsx:831`, `tests/unit/roadmap-lecture-layout.test.tsx:1072` |
| 6 | Markdown của Lesson trên `/p/` đang hỏng: code block mất fence, bảng dính chữ (`A B / 1 2` thành `AB12`), mất backtick và callout. `htmlToMarkdown` của `cgent-mcp` xử lý đúng cả bốn | Chạy hai hàm trên cùng một mẫu HTML |

Chưa xác định: agent ở lần chia sẻ đó mở browser vì lý do nào (3, 4, hay do agent tự chọn). Plan xử lý cả hai nguyên nhân có thể sửa từ phía mình.

---

## 3. Thiết kế

```mermaid
flowchart LR
    Link["Link /p/token trong chat"] --> Rule{"Agent có MCP cgent?"}
    Rule -->|Có| Tool["cgent_read_publication"]
    Tool --> Api["GET /api/v1/publications/[token]<br/>(requireWriteAccess)"]
    Api --> Id["type + id"]
    Id --> Read["getNewsItem / getLesson (có sẵn)"]
    Read --> Write["Sửa bài gốc bằng tool ghi có sẵn"]
    Rule -->|Không| Http["GET Accept: text/markdown<br/>hoặc link.md"]
    Http --> Md["/p/[token]/markdown<br/>(allowlist ADR-0022)"]
```

*(Sơ đồ chưa validate bằng `mmdc`.)*

### A. Publish Lesson trên mobile

- `LessonEditorialReader.tsx`: tách `PublicationControl` ra khỏi khối `canMutate`, chỉ còn điều kiện `canWrite`. Menu đổi trạng thái, sửa, xoá vẫn chỉ có trên desktop.
- Mobile hiện badge trạng thái + nút Publish, giống Reader của `/news` vốn đã có Publish trên mobile.
- Đổi assertion ở dòng 1072 của test: mobile **có** Publish, các nút sửa/xoá vẫn không có.

### B. Markdown cho mọi agent

- `lib/publication/load.ts`: chuyển `loadPublication` từ page sang, trang và route Markdown dùng chung.
- `lib/publication/markdown.ts`: chuyển `buildPublicNewsMarkdown` + `formatPublicNewsMeta` khỏi component. Lesson dùng lại `htmlToMarkdown` của `packages/cgent-mcp/src/markdown.ts` và bỏ bộ regex riêng trong `lesson-adapter.ts`. Nút **Copy Markdown** được sửa theo.
- `app/(publication)/p/[token]/markdown/route.ts`: trả `text/markdown; charset=utf-8`, `no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Vary: Accept`. Token sai, đã thu hồi hoặc bài bị ẩn đều trả cùng một 404.
- `next.config.ts` thêm `rewrites().beforeFiles`: `/p/:token.md`, và `/p/:token` khi header `accept` chứa `text/markdown`. Cách này không phải chạm `middleware.ts`. Tài liệu: `node_modules/next/dist/docs/app/api-reference/config/next-config-js/rewrites.md`.
- Trang HTML thêm `<link rel="alternate" type="text/markdown">`.
- Cần cả `.md` lẫn `Accept`: khảo sát của [Checkly (02/2026)](https://www.checklyhq.com/blog/state-of-ai-agent-content-negotation/) cho thấy chỉ 3/7 agent gửi `Accept: text/markdown`.

### C. `robots.ts`

- Thêm `allow: "/p/"`, giữ `disallow: "/"`. Trang vẫn `noindex, nofollow` nên không vào kết quả tìm kiếm. Sửa test `sitemap-robots-privacy.test.ts`.

### D. MCP: `cgent_read_publication` (chỉ đọc)

- Input: `link` (URL đầy đủ, `/p/<token>`, hoặc token), `includeRawText?` (chỉ cho News Item).
- `GET /api/v1/publications/[token]`: `requireWriteAccess`, trả `{ type, id }` từ `resolvePublication()` có sẵn, 404 khi không khớp.
- Output: `targetType`, `targetId`, `updatedAt` + đúng payload mà `cgent_list_news` / `cgent_get_lesson` đang trả. Không trả lại token (ADR-0029).
- Tách phần dựng payload Lesson trong `read-tools.ts` thành hàm dùng chung, không đổi output của `cgent_get_lesson`.

### E. Rule định tuyến

- `packages/cgent-mcp/src/instructions.ts` thêm một mục: gặp link `/p/<token>` của CGent thì gọi `cgent_read_publication`, không mở browser và không gọi `cgent_capture_news_url`. Chỉ mở browser khi Owner hỏi về giao diện. Link `/<topic>/<lesson>` thì gọi `cgent_get_lesson` với slug cuối.
- Ngoài repo: luồng #2 trong `~/.agents/skills/cgent/SKILL.md` thêm ngoại lệ tương ứng, `~/.gemini/config/rules/cgent-knowledge.md` thêm một dòng.

---

## 4. Tiến độ

| Phase | Nội dung | Phụ thuộc | Trạng thái |
| :--- | :--- | :--- | :--- |
| 1 | A: Publish Lesson trên mobile | — | `DONE` (2026-12-22) |
| 2 | B + C: Markdown, robots | — | `DONE` (2026-12-22) |
| 3 | D + E: MCP, rule, README | — | `DONE` (2026-12-22) |
| 4 | Đồng bộ map, kịch bản test thủ công, verify toàn bộ | 1–3 | `DONE` (2026-12-22) |

Dev commit một lần sau khi xong cả 4 phase.

---

## 5. Rủi ro và thay đổi behavior

| Mức | Rủi ro / thay đổi | Cách xử lý |
| :--- | :--- | :--- |
| Vừa | Rewrite theo header chạy khác giữa local và Vercel | Test route + `curl` trên preview trước khi lên production |
| Vừa | Browser nhận nhầm Markdown | Chỉ rewrite khi `Accept` chứa đúng `text/markdown`; test với `Accept` của Chrome |
| Vừa | Rò dữ liệu riêng qua đường Markdown | Dùng chung DTO allowlist với trang HTML; test không có `personalNote`, tags, trạng thái, `data-provenance-ref` |
| Thấp | Nội dung **Copy Markdown** của Lesson thay đổi (đúng cấu trúc hơn) | Chủ ý; thêm test cho code, bảng, callout |
| Thấp | Safari iOS có thể chặn copy sau khi gọi API | Có sẵn: toast hiện link, bấm **Copy link** lần nữa. Kiểm trên máy thật |
| Thấp | Số tool MCP 23 → 24, tool đọc 7 → 8 | Sửa 2 chỗ trong `cgent-mcp-server.test.ts` và README |

Blast radius (tra bằng `git grep`, phiên này không có GitNexus): `resolvePublication` và `loadPublicLesson` chỉ được gọi từ trang `/p/[token]` và test; `PublicationControl` có 2 nơi dùng (News Reader, Lesson Reader) và không sửa component này.

---

## 6. Ma trận Đồng bộ (`cris-how-to-sync`): 🟡 CẢI THIỆN, làm được sau khi Owner duyệt

| Kiểm tra | Trạng thái | Chi tiết |
| :--- | :--- | :--- |
| **ADR** | Tuân thủ | Chỉ đọc nên không cần ADR mới. Không trả token qua MCP |
| **Glossary** | Tuân thủ | Dùng `Publication`, không dùng "share link" / "public link" |
| **RAG / Database / ENV** | Không | Không đổi nội dung Lesson, không migration, không ENV |
| **Code Intel** | Bắt buộc | `FLOW_PUBLICATION_LINK`, route mới trong `cris-workspace-map.json` + `CRIS_WORKSPACE_MAP.md` |
| **Test thủ công** | Bắt buộc | Thêm case vào `tests/manual/publication.md` |

**Verify:** `yarn tsc --noEmit -p .`, `yarn lint`, `yarn test`, `yarn doctor --check`, `yarn intel status`, `yarn agents:sync --check`. Browser ở 375px và desktop.

**Deploy:** Next.js trước, rồi `yarn mcp:build` và kết nối lại MCP `cgent` ở từng agent.

---

## 7. Quyết định

| # | Vấn đề | Đề xuất | Trạng thái |
| :--- | :--- | :--- | :--- |
| 1 | Cho Publish trên mobile, đổi quyết định "mobile chỉ đọc" ở `b6eed5d` | Có: đây là thao tác chia sẻ, không sửa nội dung | Đã duyệt 2026-12-22 |
| 2 | Publish qua MCP | Chưa làm. Cần ADR mới vì agent sẽ tự mở nội dung riêng ra ngoài | Chưa làm (2026-12-22) |
| 3 | Dùng [Markdown for Agents](https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents) của Cloudflare thay cho phần B | Không: cần gói Pro/Business, chuyển cả khung trang, không sửa được Markdown hỏng ở mục 2 | Đã loại 2026-12-22 |

---

## 8. Phát hiện kèm, ngoài scope

- Trang `/p/` của Lesson hiển thị "Nguồn tham khảo" lấy từ `KnowledgeProvenance`, trong khi ADR-0022 ghi Provenance không bao giờ tới trang. Test đang khoá hành vi này. Plan giữ nguyên; Owner cần quyết nếu muốn ẩn.
- `cgent_search_knowledge` gặp HTTP 429 thì báo lỗi, không lùi về tìm keyword (`isTransientUpstreamFailure` trong `client.ts` thiếu 429). Gặp thật ngày 2026-12-22.
- `AGENTS.md` nhắc `yarn intel impact <symbol>` nhưng CLI không có lệnh này.
