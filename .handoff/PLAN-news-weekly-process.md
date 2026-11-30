# PLAN: Vòng đời News Inbox → Process Tuần → `savedArchived` & Auto-Purge 14 ngày

- **Trạng thái:** `IMPLEMENTED` *(Code, schema DDL, migration Turso `yarn db:news-process --apply`, unit/route tests & sync docs đã hoàn tất; chờ chạy manual test `N17–N21`)*
- **Ngày lập:** `2026-11-29` · **Cập nhật:** `2026-11-29`
- **Mốc codebase đối chiếu:** `main` @ `d23d44b`
- **Phạm vi liên quan:** `knowledge-acquisition`, `roadmap-learning`, `roadmap-assistant-abot`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/README.md`](../docs/README.md), [`docs/design-system.md`](../docs/design-system.md), [`.handoff/PLAN-knowledge-acquisition.md`](./PLAN-knowledge-acquisition.md), [`.handoff/specs/assets/news-weekly-process-wireframe.html`](./specs/assets/news-weekly-process-wireframe.html)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Chuẩn hoá vòng đời 3 pha của `NewsItem` trên `/news` với trọng tâm thao tác mượt trên mobile (`375px–390px`):
  1. **Đọc & Lọc hằng ngày (`Chờ xử lý` / `Đã lưu` / `Đã bỏ qua`):** Rút gọn toolbar bài đọc và gom quyết định xuống bottom bar **50/50** (`[Lưu / Đã lưu]` + `[Xoá]`), bỏ nút `Đưa lại Chờ xử lý`.
  2. **Dọn rác tự động (`Đã bỏ qua`):** Lưu mốc `dismissedAt` và tự xoá hẳn sau **14 ngày** qua cron hằng ngày, kèm cơ chế chống nguồn RSS nạp lại URL cũ.
  3. **Process cuối tuần (Flow 2+ → `savedArchived`):** Tách hàng đợi `Đã lưu` trong tuần thành 2 đích rõ ràng vào cuối tuần — tổng hợp vào `Lesson` (kèm `KnowledgeProvenance` & `KnowledgeRelation`) hoặc `Lưu trữ nhanh` (tham khảo thuần) — rồi nén thành bản Compact đưa sang tab **`Lưu trữ` (`savedArchived`)**.

**Làm (In-Scope):**
- Sửa `NewsReaderPanel.tsx` và `NewsDecisionBar.tsx` theo Rule 1 (bottom bar 50/50 trên mobile, xác nhận 2 nhịp cho `Xoá`, giữ double-tap save và swipe-to-dismiss).
- Thêm cột `dismissedAt`, `archivedAt`, `compactSummary` trên `NewsItem` + bảng tombstone nhẹ `NewsDismissedTombstone` chống RSS nạp lại sau purge 14 ngày.
- Bổ sung logic auto-purge `dismissed` (> 14 ngày) vào cron `/api/news/cron` (`vercel.json` chạy `0 0 * * *`).
- Mở rộng view `savedArchived` (`Lưu trữ`) trên `NewsLeftSidebar` / `NewsFeedHeader` (`NewsFeedClient.tsx`) với `NewsCompactCard` tối giản.
- Xây dựng flow **Process tuần (Flow 2+: Shortlist → Tổng hợp & Compact)** dạng mobile-first sheet (`ProcessNewsSheet.tsx`) kèm API batch (`POST /api/news/process-batch`, `POST /api/news/archive`, `POST /api/news/match-batch`) và nối `roadmap-rag-assistant` (nếu cần rút gọn đa bài theo ADR-0016).

**Không làm (Out-of-Scope):**
- Không chạm phạm vi đang khoá trong `AGENTS.md` (`Cris AI` tại `/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`).
- Không nạp `NewsItem` (kể cả `savedArchived`) vào in-memory vector store của Abot (giữ nguyên ADR-0006 & Bất biến 4 của ADR-0017).
- Không dùng bảng `KnowledgeRelation` để nối `NewsItem → Lesson` (`KnowledgeRelation` chỉ dùng cho `Lesson ↔ Lesson`). Bài `Archive-only` chỉ lưu `compactSummary` + `tags` + `canonicalUrl`.
- Không hồi sinh `KnowledgeTriage` (ADR-0011): Process News chạy từ danh sách `Đã lưu` do Owner chủ động bookmark và bấm `Gợi ý nhóm` khi cần, không tự động tạo hàng đợi gợi ý nền.
- Không động vào Phase 2 của `PLAN-knowledge-acquisition.md` (R2 private snapshot, đa `sourceType`).

---

## 2. Kiến trúc & Luồng Dữ liệu

```mermaid
flowchart TD
    Inbox["Chờ xử lý (inbox)"] -->|"Bấm Lưu / Double-tap"| Saved["Đã lưu (saved · archivedAt = null)"]
    Inbox -->|"Swipe trái / Bỏ qua"| Dismissed["Đã bỏ qua (dismissed · dismissedAt)"]
    Dismissed -->|"Bấm Lưu (đổi ý)"| Saved
    Dismissed -->|"Cron > 14 ngày"| Purge["Xoá NewsItem + ghi Tombstone 90d"]
    Saved -->|"Process Bước 1: Xoá"| Delete["Xoá khỏi DB"]
    Saved -->|"Process Bước 1: Lưu trữ nhanh"| ArchiveOnly["Lưu trữ · savedArchived (Archive-only)"]
    Saved -->|"Process Bước 2: Tổng hợp vào Lesson"| Integrate["Transaction: Lesson + KnowledgeProvenance + KnowledgeRelation"]
    Integrate -->|"Đóng dấu archivedAt + compactSummary"| ArchiveLinked["Lưu trữ · savedArchived (gắn chip Lesson)"]
    Integrate -->|"after()"| Reindex["notifyRoadmapChanged() -> Abot RAG"]
```

*(Lưu ý theo `design-doc-mermaid`: sơ đồ chưa chạy validate qua `mmdc`.)*

### 2.1. Thiết kế Dữ liệu (`prisma/schema.prisma`, Turso SQLite — ADR-0005)

Giữ nguyên `reviewStatus` (`"draft" | "published" | "dismissed"`) và `isSaved` (`Boolean`) để không phá các query/test hiện có; tách vòng đời bằng các cột thời gian:

1. **Mở rộng `NewsItem`:**
   - `dismissedAt DateTime?`: gán `new Date()` khi chuyển `reviewStatus -> "dismissed"`, đặt về `null` khi chuyển khỏi `dismissed` (vd bấm `Lưu`). Backfill `dismissedAt = updatedAt` cho các bản ghi `dismissed` hiện có khi migrate.
   - `archivedAt DateTime?`: `null` khi đang ở hàng đợi `Đã lưu` (`saved`); có giá trị khi đã nén sang `Lưu trữ` (`savedArchived`). Đặt về `null` nếu Owner chọn `Đưa lại Đã lưu`.
   - `compactSummary String?`: bản tóm tắt gọn 2–3 dòng (tối đa 320 ký tự) sinh lúc Process/Archive; `NewsCompactCard` hiển thị `compactSummary ?? tldr`.
   - Index mới:
     - `@@index([reviewStatus, dismissedAt])` (cho cron auto-purge)
     - `@@index([isSaved, archivedAt, createdAt])` (cho view `saved` vs `savedArchived`)
2. **Bảng mới `NewsDismissedTombstone` (chống RSS nạp lại sau khi purge):**
   - `canonicalUrl String @id`
   - `sourceId String?`
   - `expiresAt DateTime` *(mặc định `now + 90 ngày`)*
   - `createdAt DateTime @default(now())`
   - `@@index([expiresAt])`
   - Khi cron auto-purge xoá một `NewsItem` có `origin === "cron"` (hoặc mọi item bị purge), ghi `canonicalUrl` vào `NewsDismissedTombstone` (TTL 90 ngày). Trong `lib/news/ingest.ts#enqueueNewsUrl`, kiểm tra thêm `NewsDismissedTombstone` (`expiresAt > now`) trước khi tạo job mới; cron đồng thời dọn các tombstone đã hết hạn.
   - *Ràng buộc:* `KnowledgeProvenance.newsItemId` vẫn giữ `onDelete: SetNull` nên xoá `NewsItem` không ảnh hưởng Provenance đã đưa vào `Lesson`.

### 2.2. Quy tắc UI Mobile-First (`apple-theme.css` / `docs/design-system.md`)

1. **Toolbar bài đọc (`NewsReaderPanel.tsx#ReaderActionToolbar`):**
   - Gỡ `AddToLessonSheet` (`Đưa vào Lesson`) và nút `Xoá` khỏi toolbar trên.
   - Chỉ giữ liên kết `Mở nguồn gốc` (cùng badge metadata/nút đóng `X` trên mobile drawer).
2. **Bottom Bar 50/50 (`NewsDecisionBar.tsx`):**
   - Gỡ hoàn toàn nút `Đưa lại Chờ xử lý` (`reopen`).
   - Trên mobile (`< sm`), dùng `grid grid-cols-2 gap-2` fit đủ chiều ngang (`h-11` = 44px touch target):
     - **Cột trái (50%):** `[Lưu]` / `[Đã lưu]` (với bài `Đã bỏ qua`, bấm `Lưu` gọi `handleToggleSave` để chuyển `{ isSaved: true, reviewStatus: "published", dismissedAt: null }` lên thẳng `Đã lưu`).
     - **Cột phải (50%):** `[Xoá]` dùng **xác nhận 2 nhịp ngay trên nút** (nhịp 1: `Xoá` → nhịp 2: `Xác nhận xoá?` viền/nền `destructive`, tự reset sau 4 giây hoặc khi cuộn/đổi bài) để tránh chạm nhầm khi thao tác một tay.
3. **Left Rail & Header (`NewsFeedClient.tsx`):**
   - Cập nhật `TAB_VIEWS` theo đúng luồng:
     1. `Chờ xử lý` (`inbox`) — `reviewStatus != "dismissed" && !isSaved`
     2. `Đã lưu` (`saved`) — `reviewStatus != "dismissed" && isSaved && archivedAt == null`
     3. **`Lưu trữ`** (`savedArchived`) — `reviewStatus != "dismissed" && isSaved && archivedAt != null`
     4. `Đã bỏ qua` (`dismissed`) — `reviewStatus == "dismissed"`
     5. `Tất cả` (`all`) — mọi bài *(giữ để tìm kiếm chéo)*
   - Đầu danh sách `Đã lưu` (khi `counts.saved > 0`): dải hành động gọn **`Process tuần (N)`** + nút pill **`Process`** mở `ProcessNewsSheet`.
   - Đầu danh sách `Đã bỏ qua`: banner thông tin mỏng *"Bài bỏ qua tự xoá sau 14 ngày · Bấm Lưu để giữ lại"*.
4. **Card Compact trong `Lưu trữ` (`NewsCompactCard.tsx`):**
   - Không hiển thị thumbnail, không liệt kê `takeaways` dài.
   - Bố cục 3 tầng gọn trên mobile:
     - Hàng meta: icon platform + `domain · ngày` + nút icon `ExternalLink` (hit-area `36×36px`) ở góc phải.
     - Tiêu đề (`line-clamp-2`, chạm vào mở drawer xem nhanh + nút `Đưa lại Đã lưu` / `Xoá`).
     - Tóm tắt gọn `compactSummary ?? tldr` (`line-clamp-3`).
     - Hàng chân: nếu đã nối `Lesson` (tra qua `KnowledgeProvenance`), hiện 1 chip **`→ LessonTitle`** (link thẳng tới `/[topicSlug]/[lessonSlug]`); nếu `Archive-only`, hiện tối đa 3 `#tag`.
5. **Process News Flow 2+ (`ProcessNewsSheet.tsx`, mobile bottom/full sheet):**
   - **Bước 1 — Shortlist (`Đã lưu`):**
     - Header: `Process tuần` + badge `Bước 1/2` + nút **`Abot gợi ý nhóm`** (chỉ gọi khi bấm; gắn badge dự kiến `→ Topic / Lesson` hoặc `Cập nhật version` lên từng hàng).
     - Danh sách checkbox (`min-h-12`, dễ chạm bằng ngón cái): chọn nhiều bài + nút `Xoá` nhanh ngay cuối hàng (hoặc confirm 2 nhịp).
     - Footer sticky fit width:
       - **`Lưu trữ nhanh (N)`** *(Archive-only: nén Compact ngay không tạo `Lesson`)*
       - **`Tổng hợp → Lesson (N)`** *(chuyển sang Bước 2)*
   - **Bước 2 — Tổng hợp & Nén Compact:**
     - Segmented control: `Tạo Lesson mới` | `Nối vào Lesson có sẵn`.
     - Chọn `Topic`, `Section`, `Tiêu đề` (hoặc `Lesson` đích), `Lesson Status` (`Mục tiêu` / `Đang học` / `Đã nắm` — ADR-0010).
     - Danh sách ý chọn từ các bài nguồn (nhóm theo bài nguồn, tích hợp chỉnh sửa câu + giữ `excerpt` gốc làm `KnowledgeProvenance`).
     - Chip `relates` (`KnowledgeRelation` giữa các `Lesson` liên quan từ `match-lessons`).
     - Mục **Bản nén Compact (`savedArchived`)**: xem/sửa nhanh `compactSummary` cho từng bài trước khi đóng gói.
     - Footer sticky: `← Quay lại` + **`Chốt → Lesson & Lưu trữ`**.

---

## 3. Tiến độ Batch / Spec (`Living Progress`)

> Chia thành **4 Batch tuần tự** có boundary tách biệt để kiểm thử từng lớp và giữ CI xanh qua `agent-handoff`.

| Spec | Nhánh | Nội dung trọng tâm | Phụ thuộc | `deploy_steps` | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TASK-news-process-001` | `main` *(direct)* | Schema `dismissedAt`, `archivedAt`, `compactSummary`, `NewsDismissedTombstone`; script Turso `yarn db:news-process`; cron auto-purge 14 ngày + dedupe tombstone; cập nhật `lib/news/queries.ts` & `schemas.ts` (`savedArchived`, join `linkedLessons`) | — | Đã chạy `yarn db:news-process --apply` lên Turso (7 DDL + backfill 65 dòng) | `DONE` |
| `TASK-news-process-002` | `main` *(direct)* | Reader cleanup (`NewsReaderPanel.tsx`) + Bottom Bar 50/50 + confirm 2 nhịp `Xoá` (`NewsDecisionBar.tsx`) + Tab `Lưu trữ` trên Left Rail/Header + `NewsCompactCard.tsx` | `001` | Không | `DONE` |
| `TASK-news-process-003` | `main` *(direct)* | API `POST /api/news/process-batch` (multi-item → 1 Lesson + Provenance + Relations + Archive), `POST /api/news/archive` (`Archive-only`), `POST /api/news/match-batch` (chạy song song có cap + timeout an toàn) & `logic/news/newsService.ts` | `001` | Không | `DONE` |
| `TASK-news-process-004` | `feat/news-weekly-process` | `ProcessNewsSheet.tsx` (Flow 2+ Bước 1 & 2, mobile-first), nút `Process tuần` ở view `Đã lưu`, cập nhật `tests/unit/news-feed-ui.test.tsx`, `tests/manual/news-inbox.md`, đồng bộ `cris-code-intel` | `002`, `003` | Không | `DONE` |
| `TASK-news-process-005` | `feat/news-weekly-process` | Nâng cấp `Abot gợi ý nhóm` (Topic-first priority, chunking 20/50, `POST /internal/suggest-news-groups`, auto-check cụm Topic lớn nhất, cắt tỉa `new_topic` đơn lẻ, tạo Topic inline `+ Tạo Topic mới`, nút `Nối: <Lesson>`, banner lỗi tiếng Việt) | `004` | Cần deploy `roadmap-rag-assistant` (endpoint `/internal/suggest-news-groups`) trước hoặc cùng lúc với Next.js | `DONE` |

---

## 4. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

| Kiểm tra | Trạng thái | Chi tiết / Yêu cầu đồng bộ |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | `Tuân thủ` | Giữ `ADR-0002` (`requireWriteAccess` trên route `/api/news/*`), `ADR-0006` (không đưa `NewsItem` vào RAG index), `ADR-0010` (`Lesson Status`), `ADR-0011` (không hồi sinh `KnowledgeTriage`), `ADR-0016` (worker độc lập, đối chiếu Lesson thuộc Abot), `ADR-0017` (`KnowledgeProvenance` cấp câu, `onDelete: SetNull`). |
| **Glossary** | `Tuân thủ` | UI dùng tiếng Việt `Lưu trữ`, `Chờ xử lý`, `Đã lưu`, `Đã bỏ qua`; không dùng các từ `_Avoid_` (`bookmark`, `category`, `layer`, `triage`, `citation`). |
| **Dual-Service / RAG** | `Có điều kiện` | `POST /api/news/process-batch` gọi `notifyRoadmapChanged()` sau khi tạo/nối `Lesson`. Bước 1 `match-batch` tái sử dụng `/internal/match-lessons` hiện có của `roadmap-rag-assistant/` (không cần deploy Python trước nếu chưa thêm endpoint mới). |
| **Database & Turso** | `Bắt buộc` | Cập nhật cùng commit: `prisma/schema.prisma`, `prisma/init-turso.sql`, `roadmap-rag-assistant/tests/fixtures/schema.sql` (`yarn test:schema-sql --check`), thêm script `scripts/add-news-process-lifecycle.ts`. |
| **Code Intel & Doctor** | `Bắt buộc` | Cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json` (`FLOW_NEWS_FEED_BROWSE_AND_STATE`, `FLOW_NEWS_ADD_TO_LESSON`), `docs/code-intel/CRIS_WORKSPACE_MAP.md`, chạy `yarn intel status` và `yarn doctor --since HEAD --check`. |

---

## 5. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | Bottom bar & Reader (`Chờ xử lý` / `Đã lưu` / `Đã bỏ qua`) | Gỡ `Đưa vào Lesson` & `Xoá` khỏi toolbar trên; gỡ `Đưa lại Chờ xử lý`; bottom bar mobile 50/50 `[Lưu / Đã lưu]` + `[Xoá]`. Bài `Đã bỏ qua` bấm `Lưu` lên thẳng `Đã lưu`. | `2026-11-29` — Tập trung thao tác ngón cái, giảm nút trùng. |
| 2 | Vòng đời `Đã bỏ qua` | Lưu `dismissedAt`, cron hằng ngày tự xoá sau 14 ngày; giữ `NewsDismissedTombstone` (90 ngày) để RSS không nạp lại URL vừa purge. | `2026-11-29` — `lib/news/ingest.ts` dedupe theo `canonicalUrl` trong `NewsItem`. |
| 3 | Luồng Process News cuối tuần | Chọn **Flow 2+** (`Shortlist → Tổng hợp & Compact`), có nút tuỳ chọn `Abot gợi ý nhóm` ở Bước 1. | `2026-11-29` — Nhanh trên mobile, tránh auto-cluster chậm/sai ở `match-lessons`. |
| 4 | Bài `Đã lưu` tham khảo không vào `Lesson` | Cho phép `Lưu trữ nhanh` (`Archive-only`) sang `savedArchived` với `compactSummary` + `tags` + `canonicalUrl`; **không** gắn `relates` lên `NewsItem`. | `2026-11-29` — `KnowledgeRelation` chỉ nối `Lesson ↔ Lesson` (`prisma/schema.prisma`). |
| 5 | Vị trí & Card `savedArchived` | Tab riêng trên Left Rail tên **`Lưu trữ`**, đặt sau `Đã lưu`. Card Compact: Tiêu đề · `domain · ngày` + icon link gốc · Tóm tắt 2–3 dòng · 1 chip `→ Lesson` (hoặc `#tag`). | `2026-11-29` — Khớp mật độ mobile của `apple-theme.css`. |

---

## 6. Ghi chú Kỹ thuật (`Surprises & Discoveries`)

- `NewsFeedClient.tsx#handleToggleSave` (`components/news/NewsFeedClient.tsx:1808-1829`) đã xử lý sẵn case bấm `Lưu` trên bài `dismissed` (`{ isSaved: true, reviewStatus: "published" }`), giúp Rule 1 tái sử dụng được luôn logic client hiện có.
- `hooks/use-design.ts` hiện đang đặt `DEFAULT_DESIGN = "apple"` và `ENABLE_DESIGN_SWITCHER = false` (`app/styles/apple-theme.css`), nên mọi token/class cho UI mới (`ProcessNewsSheet`, `NewsCompactCard`, bottom bar 50/50) cần kiểm trên nền trắng `#ffffff`, muted `#f5f5f7`, ink `#1d1d1f` và accent `#0066cc` với nút bo tròn `rounded-full`.
- `app/api/news/[id]/match-lessons/route.ts` có timeout `10_000` ms cho mỗi item; khi làm `match-batch`, cần giới hạn concurrency (ví dụ 3 item/lượt) hoặc cache gợi ý ở state client trong phiên mở sheet để không làm quá tải `roadmap-rag-assistant`.
- **`TASK-news-process-005` (Nhánh `feat/news-weekly-process`, chưa merge `main`):**
  - **Fix chunking & validation:** `MatchBatchRequestSchema` & `ArchiveNewsBatchRequestSchema` nâng giới hạn lên `MAX_MATCH_BATCH_IDS = 50` / `MAX_ARCHIVE_BATCH_IDS = 50`; client (`logic/news/newsService.ts`) chia chunk `20` cho `match-batch` và `50` cho `archive`; dịch lỗi Zod sang tiếng Việt kèm banner lỗi ghim đầu sheet (`ProcessErrorBanner`).
  - **Ưu tiên Topic-first & Auto-check:** `pickAutoCheckedAbotIds` chỉ tự chọn cụm `Topic` có sẵn lớn nhất (tối đa 20 bài, không trộn nhiều Topic); `sortSavedItemsByAbotPriority` xếp hạng 5 tầng (`Cập nhật version` → `Topic có sẵn` → `New Group` → `Tham khảo lẻ` → `Chưa có gợi ý`).
  - **New Group & Tạo Topic inline:** `POST /internal/suggest-news-groups` (`roadmap-rag-assistant/rag_service/domains/roadmap/linking_advisor.py`) chỉ gợi ý `new_section` / `new_topic` cho các bài hoàn toàn chưa khớp Topic có sẵn và tự cắt tỉa `new_topic` chỉ có 1 bài (`_prune_singleton_new_topics`). Bước 2 hỗ trợ `+ Tạo Topic mới` (`newTopicTitle` trong `POST /api/news/process-batch`) và nút chọn nhanh `Nối: <Lesson>`.
  - **Cần cover tiếp sau khi mở lại nhánh:**
    1. Test browser live cho luồng `New Group` (pill nét đứt + tạo Topic inline + commit lên DB local/staging).
    2. Chạy đầy đủ Python test suite (`cd roadmap-rag-assistant && .venv/bin/python -m pytest -q`) và evals router (`router-check`, `holdout`, `confuse`).
    3. Chạy manual test `N17–N21` trong `tests/manual/news-inbox.md` và ghi kết quả theo quy ước `tests/manual/README.md`.
    4. Khi deploy production: deploy `roadmap-rag-assistant` (có `/internal/suggest-news-groups`) trước hoặc đồng bộ với Next.js.

---

## 7. Rev 2 (2026-11-30) — Tối ưu Mapping K-Hub & Lọc nhiễu Tóm tắt

- **Sửa lỗi nền trên `roadmap-rag-assistant/`:**
  - Bổ sung `Literal` vào `rag_service/api/schemas.py` (trước đó thiếu import khiến `SuggestedNewGroup` lỗi Pydantic/Ruff/Mypy trên `/internal/suggest-news-groups`).
  - Sửa `_collect_live_topic_catalog` đọc từ `engine.meta_documents()` (`_vector_store._docs_map`) kèm `ensure_fresh()` thay vì `engine.documents` không tồn tại trên `HybridRagEngine`.
- **Tầng 1 (`news-ingest-worker/` — tiền xử lý & tóm tắt):**
  - Thêm `news_worker/extractors/cleaner.py` lọc thẻ acoustic (`[Music]`, `[Applause]`, `♪`), dòng CTA/sponsor/affiliate/newsletter/footer muộn, gộp dòng lặp Vision OCR, chặn description toàn link/hashtag/timestamp (`is_substantive_description`) để video YouTube/TikTok leo đúng lên Whisper/Vision, và cắt ngữ cảnh 3 vùng Head/Mid/Tail (`clip_content_smart`).
  - Cập nhật prompt Vision (`media.py`) bỏ UI nền tảng và slide outro kêu gọi tương tác; nâng cấp `summarizer.py` (`Signal vs. Noise`, takeaway self-contained cho K-Hub) và `schemas.py` (sửa dấu `**` lẻ, khử trùng lặp takeaway, loại tag chung chung).
- **Tầng 2 (`roadmap-rag-assistant/` — K-Hub Mapping & Out-of-Scope Gate):**
  - Nâng cấp `linking_advisor.py`: trích xuất concept từ `**...**` và loại tag loại nội dung; sửa false positive cho tiêu đề ngắn (`_is_duplicate_candidate`) và từ chung (`_has_version_update_signal`); chấm điểm đa tín hiệu chuẩn hoá (vector + lexical + tag/concept) kèm Out-of-Scope gate; vote Topic/Section theo trọng số + Topic centroids (`engine.py`); thêm `match_news_batch` và endpoint `POST /internal/match-lessons-batch`; bổ sung phân loại `existing_section` / `reference_only` trong `suggest_news_groups`.
- **Tầng 3 (`Next.js` & `ProcessNewsSheet`):**
  - `POST /api/news/match-batch` gọi `/internal/match-lessons-batch` trong 1 lượt và tự fallback HTTP `404`/`405` về luồng `/internal/match-lessons` + `/internal/suggest-news-groups` để deploy zero-downtime.
  - Thêm `lib/provenance/statement-dedupe.ts` tự bỏ chọn ý nhiễu/CTA và ý trùng giữa nhiều bài nguồn ở Bước 2, giới hạn sẵn 30 ý/lượt, auto-prefill `append_to_lesson` khi có `versionUpdateHint`/`duplicateWarning`, majority-vote Topic/Section và tạo tiêu đề Lesson evergreen (`deriveLessonTitle`).
  - Bước 1 thêm pill `+ Tham khảo / Ngoài K-Hub (N)` để chọn nhanh toàn bộ tin tham khảo/ngoài phạm vi sang `Lưu trữ`.
