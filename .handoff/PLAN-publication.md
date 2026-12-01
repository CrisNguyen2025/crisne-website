# PLAN: Publication — link unlisted `/p/<token>` cho News Item (sau này cho Lesson)

- **Trạng thái:** `IN_PROGRESS` (code 3 phase đã lên `main` @ `406e523`, đã migrate Turso `yarn db:publication --apply`; còn manual test PB2, PB6–PB8, PB10–PB11)
- **Ngày lập:** 2026-12-01 · **Cập nhật:** 2026-12-01
- **Mốc codebase đối chiếu:** `main` @ `ef00547`
- **Phạm vi liên quan:** `knowledge-acquisition`, `auth-security`
- **Tài liệu liên hệ:** [`docs/adr/0022-owner-only-site-except-publication-link.md`](../docs/adr/0022-owner-only-site-except-publication-link.md), [`GLOSSARY.md`](../GLOSSARY.md), [`docs/README.md`](../docs/README.md), [`.handoff/BACKLOG.md`](./BACKLOG.md)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Owner bấm **Publish** trên một News Item, nhận link `/p/<token>` để gửi đi. Người nhận mở link là đọc được ngay bản read-only, không cần đăng nhập. Owner thu hồi được bất cứ lúc nào. Khái niệm `Publication` viết chung để sau này Lesson chỉ cần thêm một cột FK và một adapter.
- **Kiểm chứng được khi:** cửa sổ ẩn danh mở `/p/<token>` thấy nội dung. `/news`, `/api/*`, `/portfolio` vẫn bị chặn. Sau khi thu hồi, link trả 404.

**Làm (In-Scope):**
- Bảng `Publication` (FK `newsItemId`), migration Turso, fixture test SQL.
- Lõi chung `lib/publication/` (token, tra cứu, publish/unpublish, registry adapter).
- Adapter News Item, trang `/p/[token]`, ngoại lệ `/p/` trong middleware.
- API Owner `POST`/`DELETE /api/news/[id]/publication` và nút Publish trong `NewsReaderPanel`.
- Đồng bộ code intel, invariants của `cris-how-to-sync`, kịch bản test thủ công.

**Không làm (Out-of-Scope):**
- Không chạm phạm vi đang khoá trong `AGENTS.md` (Cris AI, `/portfolio`, `components/floating-bot/**`).
- **Adapter Lesson**: làm ở plan sau. Phase 1 chỉ chừa sẵn chỗ trong registry, không thêm cột `roadmapItemId`.
- Không snapshot, không `expiresAt`, không đếm lượt xem (ADR-0022, Considered Options).
- Không đọc, ghi hay xoá cột `NewsItem.isPublic`/`publicAt`/`slug` (ADR-0019, ADR-0022).
- Không dọn các việc treo từ ADR-0019 (route nhận `x-internal-key`, sitemap/robots/JSON-LD của Lesson).
- Không cần RAG reindex hay sửa service Python, vì nội dung không đổi.

---

## 2. Thiết kế

```mermaid
flowchart LR
    Owner["Owner · NewsReaderPanel"] -->|"POST /api/news/[id]/publication"| Svc["lib/publication · publish()"]
    Svc --> DB[("Publication (token, newsItemId)")]
    Owner -->|"copy link"| Visitor["Visitor"]
    Visitor -->|"GET /p/[token]"| MW["middleware · cho qua /p/"]
    MW --> Page["app/(publication)/p/[token]/page.tsx"]
    Page -->|"findByToken()"| DB
    Page -->|"adapter.loadPublic(newsItemId)"| Adapter["newsItemAdapter (allowlist)"]
    Adapter --> News[("NewsItem")]
```

*(Sơ đồ chưa validate bằng `mmdc`.)*

### 2.1. Dữ liệu (`prisma/schema.prisma`, Turso — ADR-0005)

```prisma
model Publication {
  id         String    @id @default(uuid(7))
  token      String    @unique                 // randomBytes(24).toString("base64url")
  newsItemId String?   @unique
  newsItem   NewsItem? @relation(fields: [newsItemId], references: [id], onDelete: Cascade)
  createdAt  DateTime  @default(now())
  // Lesson (plan sau): roadmapItemId String? @unique → RoadmapItem, onDelete: Cascade
}
// NewsItem thêm back-relation: publication Publication?
```

- Mỗi dòng có đúng một FK khác `null`. Ràng buộc này kiểm ở tầng app (`lib/publication`), SQLite không có CHECK qua Prisma.
- Migration: script `scripts/add-publication.ts` + `yarn db:publication`, theo mẫu `scripts/add-news-process-lifecycle.ts`. Cập nhật `prisma/init-turso.sql` và chạy `yarn test:schema-sql`.

### 2.2. Lõi chung `lib/publication/`

| File | Nội dung |
| :--- | :--- |
| `token.ts` | `createPublicationToken()`: `randomBytes(24).toString("base64url")`. `isPublicationTokenShape()` lọc token sai dạng trước khi query DB. |
| `service.ts` | `PublicationTarget = { type: "news_item"; id }` (sau này thêm `"lesson"`) + map `TARGET_COLUMNS` target → cột FK. `publish(target)`: upsert, trả token đang có hoặc tạo mới. `unpublish(target)`: xoá dòng. `getPublicationToken(target)`. `resolvePublication(token)` → `PublicationTarget \| null`. |
| `news-item-adapter.ts` | `loadPublicNewsItem(id) → PublicNewsItemDto \| null` (allowlist). Không có registry `adapters.ts`: mỗi loại có cách render riêng, nên page `/p/[token]` rẽ nhánh theo `target.type`. |
| `paths.ts` | `PUBLICATION_PATH_PREFIX = "/p/"`, `publicationPath(token)`. |

Không có class hay interface thừa. Registry là một object literal, thêm Lesson nghĩa là thêm một key.

### 2.3. Adapter News Item (`lib/publication/news-item-adapter.ts`)

- `select` allowlist: `title`, `canonicalUrl`, `domain`, `author`, `thumbnailUrl`, `tldr`, `takeaways`, `publishedAt`. Lấy từ `lib/news/public-queries.ts` cũ (`git show ba7021c^:lib/news/public-queries.ts`), bỏ `slug`/`publicAt`.
- Điều kiện hiển thị: `ingestStatus ∈ {ready, partial}` và `reviewStatus ≠ "dismissed"`. Không thoả điều kiện thì trả `null` → 404. Item được bỏ dismiss thì link sống lại vì nội dung là live.
- Không bao giờ select: `personalNote`, `tags`, `sourceId`/`source`, `reviewStatus`, `readState`, `isSaved`, `provenances`.

### 2.4. Trang `/p/[token]`

- `app/(publication)/p/[token]/layout.tsx` + `page.tsx`: route group riêng, không dùng layout Owner (sidebar, Roadmap Assistant, `PwaServiceWorkerRegistrar`).
- Server Component, `dynamic = "force-dynamic"`, `notFound()` cho mọi trường hợp lỗi (token sai dạng, không có, adapter trả `null`).
- `generateMetadata`: `robots: { index: false, follow: false }`, `referrer: "no-referrer"`, OpenGraph (`title`, `description = tldr`, `images = thumbnailUrl`).
- Giao diện dựa trên trang `app/(public-news)/news/[slug]/page.tsx` cũ (`git show ba7021c^:...`) và `components/news/EmphasisText.tsx`. Bỏ link "Tất cả bài". Giá trị optional qua formatter (`formatDateTime`, ...). Tuân `docs/design-system.md`.
- Link "Mở nguồn gốc" dùng `toSafeHttpHref` + `rel="noopener noreferrer"`.

### 2.5. Middleware

- Thêm `if (pathname.startsWith(PUBLICATION_PATH_PREFIX)) return NextResponse.next();` trước nhánh `!isAuthed`.
- Test bắt buộc (`tests/route/middleware.test.ts`): `/p/abc` cho qua khi chưa đăng nhập; `/p`, `/portfolio`, `/pxyz`, `/news` vẫn chuyển về `/login`; `/api/p/...` vẫn 401.

### 2.6. API Owner & UI

- `app/api/news/[id]/publication/route.ts`: `POST` (publish, trả `{ token, path }`) và `DELETE` (unpublish, 204). Cả hai gọi `requireWriteAccess` trước khi đọc dữ liệu. News Item không tồn tại thì trả 404.
- `NewsItemDto` thêm `publicationToken: string | null`, lấy qua `include: { publication: { select: { token: true } } }` trong các query đang map sang DTO (`lib/news/queries.ts`, `toNewsItemDto` ở `lib/news/schemas.ts`). Không fetch trong `useEffect`.
- `ReaderActionToolbar` (`components/news/NewsReaderPanel.tsx`): nút `<Button>` **Publish**, icon `lucide-react`. Khi đã publish thì hiện nút **Copy link** (`window.location.origin + path`) và **Thu hồi**, thu hồi cần xác nhận 2 nhịp giống nút `Xoá`. Cập nhật state item tại chỗ bằng callback cập nhật item sẵn có của `NewsFeedClient`.

---

## 3. Tiến độ (`Living Progress`)

| Phase | Nội dung | Phụ thuộc | Trạng thái |
| :--- | :--- | :--- | :--- |
| 1 | Schema + migration script + `init-turso.sql` + fixture; `lib/publication/` (token, service, paths) + test; middleware + route test | — | `DONE` (2026-12-01, `main` @ `406e523`). Đã chạy `yarn db:publication --apply` lên Turso (`PRAGMA foreign_keys: 1`, `Schema already up to date`) |
| 2 | Adapter News Item + trang `/p/[token]` + API `publication` + `NewsItemDto.publicationToken` + nút trong Reader; route test cho API và trang | 1 | `DONE` (2026-12-01, `main` @ `406e523`) |
| 3 | Đồng bộ: mục `Publication` trong `GLOSSARY.md` (đã ghi 2026-12-01), `ARCHITECTURAL_INVARIANTS.md` (thêm ADR-0022), `cris-workspace-map.json` (flow `FLOW_PUBLICATION_LINK`), `tests/manual/publication.md`, `yarn doctor --check` | 2 | `DONE` (2026-12-01, `main` @ `406e523`): GLOSSARY, `ARCHITECTURAL_INVARIANTS.md` (ADR-0022 + từ cấm), `cris-workspace-map.json` (`FLOW_PUBLICATION_LINK`, 3 entry point, `MODEL_PUBLICATION`, rule ADR-0022), `docs/code-intel/CRIS_WORKSPACE_MAP.md`, `tests/manual/publication.md` |

Commit một lần sau khi xong cả 3 phase.

---

## 4. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

| Kiểm tra | Trạng thái | Chi tiết / Yêu cầu đồng bộ |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | `Có điều kiện` | ADR-0022 thay ADR-0019, mở đúng tiền tố `/p/`. Allowlist giữ ADR-0010 (Lesson Status), ADR-0017 (Provenance). ADR-0002: API publish gọi `requireWriteAccess`. |
| **Glossary** | `Bắt buộc` | Thuật ngữ mới `Publication`. Tránh "published" (trùng `reviewStatus`) và "share" (trùng PWA Share Target). Đề xuất `_Avoid_`: public link, share link, published item. |
| **Dual-Service / RAG** | `Không` | Không đổi nội dung Lesson, không gọi `notifyRoadmapChanged()`. Không chạm service Python. |
| **Database & Turso** | `Bắt buộc` | `prisma/schema.prisma`, `prisma/init-turso.sql`, `yarn test:schema-sql --check`, `yarn db:publication --apply` trên Turso trước khi deploy. |
| **ENV** | `Không` | Link tuyệt đối lấy từ `window.location.origin`. |
| **Code Intel & Doctor** | `Bắt buộc` | `cris-workspace-map.json` + `yarn intel status`; `yarn doctor --since HEAD --check` (route mới phải qua `BE-ROUTE-AUTH`). |

---

## 5. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | "Publish" nghĩa là gì | Link chia sẻ unlisted kèm token, không mở trang gốc cho Visitor | `2026-12-01` — ADR-0022 |
| 2 | Nội dung sau khi sửa | Live theo bản gốc, không snapshot | `2026-12-01` — ADR-0022 |
| 3 | Dạng link | `/p/<token>`, Visitor mở là xem ngay, không login | `2026-12-01` — ADR-0022 |
| 4 | Thứ tự | News Item trước, Lesson sau, dùng chung một khái niệm | `2026-12-01` — yêu cầu Owner |
| 5 | Schema | FK riêng cho từng loại + `onDelete: Cascade`, không polymorphic | `2026-12-01` — ADR-0022 (purge 14 ngày tự dọn) |
| 6 | Middleware `/p/` | Sửa ở Phase 1, sau một lần hoãn | `2026-12-01` — Owner đồng ý sau khi được báo risk HIGH |

---

## 6. Rủi ro cần verify & Ghi chú

- **Cascade trên Turso/libSQL (2026-12-01):** đã kiểm cascade chạy đúng ở 2 chỗ. (1) Engine SQLite gốc, test `tests/route/publication-service.test.ts`. (2) `PrismaLibSQL` trên file DB tạm: `PRAGMA foreign_keys = 1` mặc định, xoá `NewsItem` thì `Publication` mất theo. Vì vậy không cần sửa `lib/news/purge.ts` hay `deleteNewsItem`. **Đã xác nhận trên Turso remote (2026-12-01):** `PRAGMA foreign_keys: 1`, đã chạy `yarn db:publication --apply` (`Schema already up to date`).
- **`prisma format` (2026-12-01):** lệnh này căn lề lại toàn bộ `schema.prisma`, vượt scope. Không chạy lệnh này, chỉ dùng `prisma validate`.
- **Middleware (2026-12-01):** ban đầu Owner hoãn (risk HIGH vì chạy trên mọi request), sau đó đồng ý sửa. Nhánh `startsWith(PUBLICATION_PATH_PREFIX)` đặt sau `SHARE_QUICK_PATH`, trước nhánh API. Test trong `tests/route/middleware.test.ts` gồm: `/p/<token>` cho qua; `/p`, `/portfolio`, `/pxyz`, `/news` chuyển về `/login`; `/api/p/abc` trả 401.
- **Service worker:** kiểm `public/sw.js` không cache `/p/*`, để link đã thu hồi không còn đọc được từ cache.
- **Nút back của trình duyệt:** trang `/p/*` không có link nội bộ nào dẫn vào khu Owner. Nếu có, Visitor bấm vào sẽ bị chuyển về `/login`.
- **Phase 2 lệch so với thiết kế (2026-12-01):**
  - `NewsItemDto.publicationToken` là field optional, chỉ `queryNewsFeed` gắn (cùng cách với `linkedLessons`), để 9 chỗ gọi `serializeNewsItem` không phải sửa. Sau khi PATCH, item mất field này. `PublicationControl` giữ state riêng theo `key={item.id}`, và bấm Publish lại vẫn trả link cũ, nên không bị sai.
  - Root layout (`app/layout.tsx`) bọc cả `/p/`. Muốn tách hẳn thì phải tách nhiều root layout, việc quá lớn. Vì vậy chỉ ẩn Abot bằng `components/site-chatbot.tsx` (thêm `/p/`). `GlobalSearchPalette` và WebMCP đã tự tắt khi không có quyền ghi. Visitor mở `/p/` sinh 1 request `GET /api/roadmap-assistant/me` → 401, giống trên `/login`, không lộ dữ liệu.
  - Link gốc được làm sạch (`http(s)` hoặc `null`) trong adapter phía server, không import `toSafeHttpHref` từ `NewsReaderPanel` (client module).
- **Kiểm trên browser (2026-12-01, DB copy đang bị ignore, server dev):** Owner bấm Publish → `POST` 200, hiện Copy link / Thu hồi. Visitor (`DEV_OWNER_BYPASS=false`): `/p/<token>` 200; token lạ 404; `/p`, `/portfolio`, `/news` 307 về `/login`; `POST`/`GET` API 401. HTML không chứa `personalNote`/tags, có `noindex, nofollow`, `no-referrer`, `og:title`, không có canonical. Bề rộng 375px không cuộn ngang, không có Abot.
- **Lỗi có sẵn, không thuộc task này:** (1) `prisma/dev.db` đang được git track nhưng đã cũ (thiếu `dismissedAt`, `archivedAt`), nên `dev-local` lỗi ở `/news`. (2) CSS do dev server Turbopack compile thiếu các rule `tinder-*`, `news-reader-content-stack`, `pwa-welcome` dù chúng có trong `app/styles/globals.css`, nên Reader bị lớp phủ đỏ `.tinder-card-veil` (opacity 1) che kín. Chưa kiểm trên `yarn build`.
