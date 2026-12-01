# PLAN: News Factory — đưa News Item vào Lesson thành bài đọc liền mạch

- **Trạng thái:** `IMPLEMENTED` (cả 4 batch xong và đã verify ngày 2026-12-01 trên `feat/news-factory`, chưa commit). Còn: manual NF1–NF7, deploy `roadmap-rag-assistant` trước Next.js, 3 risk ghi ở các spec 001/003
- **Ngày lập:** 2026-12-01 · **Cập nhật:** 2026-12-01 (Rev 2: UX Bước 3 hiện cả bài, lối tắt nhấn giữ, chốt gỡ legacy)
- **Mốc codebase đối chiếu:** `main` @ `e0a83d2`. Working tree đang có thay đổi news chưa commit (versioning, `lib/news/*`, schema). Cần commit phần đó trước khi bắt đầu Batch 1 để baseline không lệch.
- **Phạm vi liên quan:** `knowledge-acquisition` (`private-news`), `roadmap-learning`, `roadmap-assistant-abot`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`PLAN-knowledge-acquisition.md`](./PLAN-knowledge-acquisition.md) (Bất biến 0–5), [`PLAN-news-weekly-process.md`](./PLAN-news-weekly-process.md) (Flow 2+), [`BACKLOG.md`](./BACKLOG.md)

> "News Factory" là tên tính năng, không phải thuật ngữ domain. Không thêm vào `GLOSSARY.md`. UI vẫn dùng các từ đã có: `Tổng hợp → Lesson`, `Bản nháp`.

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Khi Owner đưa một hoặc nhiều News Item vào Lesson, nội dung được ghi vào phải **đọc liền mạch như một phần của bài**. Cụ thể: có heading, nằm đúng mục của Lesson đang có, gộp các ý trùng giữa các nguồn, và không lặp lại điều bài đã nói. Provenance cấp câu vẫn giữ nguyên. Abot viết bản nháp, Owner xem và sửa trên mobile (375–390px) rồi mới chốt.
- **KPI chính:** Lesson đọc liền mạch, đo bằng **tỉ lệ khối Owner phải sửa hoặc bỏ trong bản nháp trước khi chốt** (`editRatio`), ghi thành score Langfuse trên trace của bản nháp. Mục tiêu sau 4 tuần dùng: trung vị `editRatio` ≤ 0.3.

### Hiện trạng (B1) — chỗ đứt gãy

| Chặng | Đã có | Đứt gãy |
| :--- | :--- | :--- |
| Thu thập → Inbox → Lưu → Process tuần → Lưu trữ | Flow 2+ đầy đủ (`ProcessNewsSheet.tsx`, `process-batch`, `archive`, `match-batch`, Abot gợi ý nhóm, khử trùng ý `statement-dedupe.ts`) | Không còn đứt gãy lớn |
| Ghi nội dung vào Lesson | `buildStatementsHtml` ([`lib/provenance/markers.ts:56`](../lib/provenance/markers.ts)) dựng mỗi ý thành một `<p>` | **Không có heading**, nối vào **cuối bài** ([`process-batch/route.ts:150`](../app/api/news/process-batch/route.ts), [`[id]/integrate/route.ts:93`](../app/api/news/%5Bid%5D/integrate/route.ts)). Lesson đã có H2 thì ý mới vẫn rơi xuống đáy, không liên quan gì tới mục lục `On this page` |
| Ý từ nhiều nguồn | Khử trùng theo chuỗi ở client | Các ý cùng nói một điều vẫn thành nhiều `<p>` rời, không gộp thành đoạn văn |
| Đối chiếu với nội dung bài | `match-lessons` chỉ chọn **Lesson đích** | Không kiểm ý mới đã có trong bài chưa |
| Xem trước khi chốt | Không có | Owner chỉ thấy kết quả sau khi đã ghi vào DB |
| Lối 1 tin | Route `/api/news/[id]/integrate` + `AddToLessonSheet.tsx` (809 dòng) | **Không còn component nào mount `AddToLessonSheet`** (đã gỡ khỏi toolbar ở Quyết định 1 của Process tuần). Route và component đều mồ côi, lại trùng logic với `process-batch` |
| Abot viết bài | `lesson_content.py` có `write_mode` (`append`, `fill_h2_section`), `validate_lesson_draft`, retry strict, `extract_html_outline` | `merge_h2_section` (`lesson_content.py:418`) **thay thế** cả mục H2, nên dùng lại sẽ làm mất marker Provenance đang có trong mục đó. Không dùng nó cho News Factory |

**Làm (In-Scope):**
- Endpoint Abot `POST /internal/draft-news-lesson`: nhận outline và nội dung Lesson đích cùng các ý đã đánh số, trả **bản nháp có cấu trúc (JSON)**, không trả HTML tự do.
- Route Next.js `POST /api/news/draft-lesson` làm proxy (Owner-only), có fallback khi Abot lỗi hoặc chưa deploy.
- `process-batch` nhận thêm trường tuỳ chọn `draft`. Server tự dựng HTML và marker, rồi **chèn vào cuối đúng mục H2**, không thay thế nội dung cũ. Không có `draft` thì chạy như hiện tại.
- Bước 3 `Bản nháp` trong `ProcessNewsSheet` (component mới `LessonDraftPreview.tsx`): hiện **cả bài sau khi ghép**, khối mới tô nền, mục cũ không đổi thì thu gọn. Owner sửa, bỏ, đổi mục từng khối qua bottom sheet `⋯`, hoặc chọn `Dùng bản thô`.
- Lối tắt 1 tin từ Reader (bài `Đã lưu`, `ready`): **nhấn giữ nút `Lưu / Đã lưu`** mở menu có `→ Đưa vào Lesson`, rồi mở chính `ProcessNewsSheet` với bài đó và vào thẳng Bước 2. Gỡ `AddToLessonSheet.tsx` và `/api/news/[id]/integrate` (Quyết định 5).
- Đo `editRatio` qua Langfuse score.

**Không làm (Out-of-Scope):**
- Không chạm Cris AI (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`). Không đổi behavior của luồng 👍/👎 trong `lib/ai/langfuse.ts`; chỉ thêm hàm mới.
- Không đổi schema DB, không thêm bảng (`+0` migration).
- Không nạp News Item hay Provenance vào in-memory index (ADR-0006, Bất biến 4). Bản nháp chỉ dùng nội dung tin làm input prompt, không lưu lại.
- Không để Abot tự ghi Lesson. Abot chỉ trả bản nháp, Next.js ghi trong transaction sau khi Owner bấm chốt.
- Không đổi Shortlist (Bước 1), Lưu trữ nhanh, auto-purge, Publication, worker (`news-ingest-worker/`, ADR-0016).
- Không sửa `merge_h2_section` hay luồng `draft_item_content` qua chat của Abot.
- Không làm Phase 2 của Knowledge Acquisition.

---

## 2. Thiết kế

### 2.1. Luồng tổng thể

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner (mobile)
    participant S as ProcessNewsSheet
    participant N as Next.js /api/news/*
    participant A as Abot /internal/draft-news-lesson
    participant DB as Turso

    O->>S: Bước 2 chọn đích + ý (S1..Sn)
    S->>N: POST /api/news/draft-lesson
    N->>DB: đọc Lesson đích (content, outline)
    N->>A: outline + nội dung bài (plain, cắt) + ý S1..Sn
    A-->>N: DraftResult JSON (sections, skipped, traceId)
    N->>N: validate (statementIds ⊆ input, heading, secret)
    N-->>S: DraftResult (hoặc fallback: raw)
    O->>S: Bước 3 sửa / bỏ khối / đổi mục → Chốt
    S->>N: POST /api/news/process-batch {..., draft, draftMeta}
    N->>DB: transaction: render HTML + marker, chèn theo H2, Provenance, archive
    N-->>S: 201
    N--)A: after(): notifyRoadmapChanged()
    N--)N: after(): Langfuse score editRatio
```

*(Theo `design-doc-mermaid`: sơ đồ chưa chạy validate qua `mmdc`.)*

### 2.2. Hợp đồng bản nháp (JSON có cấu trúc)

Abot **không trả HTML**. Nó trả cấu trúc dưới đây, và Next.js dựng HTML ở server, nhờ vậy marker và escape luôn nằm trong tay Next.js:

```ts
type DraftResult = {
  sections: Array<{
    placement: "existing_h2" | "new_h2";   // existing_h2: chèn vào cuối mục H2 có sẵn
    heading: string;                        // text H2 đích (existing) hoặc H2 mới
    blocks: Array<{
      subheading?: string;                  // H3 tuỳ chọn
      text: string;                         // 1 đoạn, plain text (không markup)
      statementIds: string[];               // ≥1, tập con của S1..Sn
    }>;
  }>;
  skipped: Array<{ statementId: string; reason: "covered_in_lesson" | "merged_duplicate" | "noise" }>;
  traceId: string | null;
};
```

Quy tắc validate (Zod ở Next.js, Pydantic ở Abot):
- Mỗi `block.statementIds` có ít nhất 1 phần tử và mọi id phải nằm trong input. Mỗi id input xuất hiện ở ít nhất một block hoặc trong `skipped`.
- `placement: "existing_h2"` thì `heading` phải khớp (so `fold`, như `merge_h2_section`) một H2 trong outline lúc gửi đi.
- Giới hạn: tối đa 30 ý (`MAX_STATEMENTS_PER_BATCH` có sẵn), 6 section, 600 ký tự/block. Không chứa secret (`contains_secret`), không còn placeholder (giống `validate_lesson_draft`).
- Abot validate lỗi thì retry 1 lần với `strict_retry_reason` (pattern có sẵn ở `lesson_content.py:650`). Vẫn lỗi thì trả `422`, và Next.js trả `{ mode: "raw" }` để UI tự rơi về bản thô.

### 2.3. Dựng HTML & chèn (Next.js, lúc chốt)

- Mỗi `statementId` sinh một `claimRefKey` (UUID, Bất biến 0). Một block dựng thành `<p>{escape(text)}{marker(S_a)}{marker(S_b)}</p>`. Block có `subheading` thì thêm `<h3>` phía trước. Section `new_h2` thì thêm `<h2>`.
- `KnowledgeProvenance` mỗi `statementId` một bản ghi. `excerpt` lấy câu gốc của ý. `authorType` = `ai_assisted` nếu `text` khác câu gốc, ngược lại là `ai_generated` (giữ đúng quy tắc hiện tại ở `ProcessNewsSheet.tsx:285`).
- Hàm mới `insertIntoH2Section(existingHtml, heading, html)` (`lib/provenance/lesson-merge.ts`): chèn **trước H2 kế tiếp**, tức vào cuối mục đích, **không xoá gì**, nên marker cũ còn nguyên. Chạy trên `content` **đọc lại trong transaction**, không dùng bản lúc tạo nháp. Không tìm thấy H2 (Owner đã đổi tên hoặc xoá trong lúc đó) thì thêm `<h2>` mới ở cuối bài, và response trả `relocatedSections` để UI báo.
- `create_lesson`: bài mới thì toàn bộ section là `new_h2`. Nếu `sections` rỗng (mọi ý đều bị `skipped`), trả `409 NOTHING_TO_INTEGRATE`.
- Không có `draft` thì giữ đúng nhánh `buildStatementsHtml` + nối cuối như hiện tại (chế độ `Dùng bản thô`, tương thích ngược, rollback an toàn).

### 2.4. Abot (`roadmap-rag-assistant/`)

- Module mới `rag_service/domains/roadmap/news_lesson_draft.py`. Prompt đăng ký `register_prompt("abot-news-lesson-draft", "1.0", ...)`. Dùng `router_llm` như `suggest_news_groups`. Ý tin và nội dung bài đi qua `escape_prompt_data`.
- Input: `topic`, `section`, `lesson_title`, `outline` (`extract_html_outline`), `existing_plain` (cắt `MAX_EXISTING_CHARS`), `statements: [{id, text, source_title}]`, `mode` (`create_lesson` | `append_to_lesson`).
- Prompt yêu cầu: gộp các ý cùng nghĩa vào một block (liệt kê đủ `statementIds`). Ưu tiên `existing_h2` khi khớp mục có sẵn. Bỏ ý mà bài đã nói và ghi vào `skipped: covered_in_lesson`. Viết tiếng Việt, giữ thuật ngữ tiếng Anh. Không bịa thông tin ngoài các ý được đưa vào.
- Route `POST /internal/draft-news-lesson` trong `api/routes.py`, cạnh `/internal/match-lessons-batch` (dùng chung admin key). **Không** ghi gì vào index hay DB.

### 2.5. UX mobile (`ProcessNewsSheet` 3 bước)

```
Bước 1 Chọn (giữ nguyên) → Bước 2 Ý & đích (giữ nguyên, nút footer đổi thành "Xem bản nháp →")
→ Bước 3 Bản nháp (mới)

┌─ Bản nháp · AI Agents › Tool Use ──────── ✕ ┐
│ [3 đoạn mới ↓]   ⓘ 2 ý bỏ qua   [Xem]        │  ← thanh dính đầu
│ ▸ ## Tổng quan                     (thu gọn) │
│ ▾ ## Kiến trúc                               │
│   đoạn cũ… (chữ muted)                       │
│ ▓▓ Mới  Đoạn gộp từ 2 nguồn…          ⋯      │
│ ▓▓      ⓢ 2 nguồn                            │
│ ▸ ## Ví dụ                         (thu gọn) │
│ ▾ ## Cập nhật 2026-12          (mục mới)     │
│ ▓▓ Mới  …                              ⋯      │
├──────────────────────────────────────────────┤
│ [← Quay lại]            [Chốt → Lesson]      │
└──────────────────────────────────────────────┘
```

- **Mặc định hiện cả bài sau khi ghép**, khối mới tô nền. Mục H2 cũ **không có khối mới thì thu gọn** (chỉ còn tiêu đề, chạm để mở). Mục có khối mới hoặc mục mới thì mở sẵn. Phần mở đầu trước H2 đầu tiên (nếu có) cũng thu gọn.
- **Thanh dính đầu:** chip `N đoạn mới ↓`. Mỗi lần chạm cuộn tới khối mới kế tiếp (vòng lại khối đầu), có `aria-live` báo "Đoạn 2/3". Bên cạnh là `ⓘ N ý bỏ qua`.
- **Dựng bản ghép ở client:**
  - Bản ghép dùng chung `renderDraftHtml` và `insertIntoH2Section`. Đây là hàm thuần trong `lib/provenance/lesson-merge.ts`, chạy được ở cả client lẫn server, nên bản xem trước khớp đúng với bản sẽ ghi. Riêng ở preview, marker dùng key tạm `preview-<statementId>`; key thật chỉ sinh ở server lúc chốt.
  - HTML cũ đi qua `contentToHtml` (`lib/roadmap/content-utils.ts:43`), giống `LessonEditorialReader.tsx:409`. Sau đó tách theo H2 để thu gọn/mở từng mục.
  - Khối mới render bằng React (text đã escape), không dùng `dangerouslySetInnerHTML`. Chỉ phần HTML cũ của Lesson (Owner-only, đang render y như vậy ở trang Lesson) mới dùng `dangerouslySetInnerHTML`.
  - `/api/news/draft-lesson` trả kèm `lessonContent` (content hiện tại) và `lessonUpdatedAt`, để client không phải fetch thêm.
- `⋯` trên mỗi khối mới mở bottom sheet nhỏ:
  - `Sửa đoạn`: textarea.
  - `Đổi mục`: danh sách H2 cùng `Mục mới…`.
  - `Bỏ khối`.
  
  Mọi vùng chạm ≥ `min-h-12`, nút dùng `<Button>`, icon `lucide-react`. Khối cũ không có `⋯` vì Bước 3 không sửa nội dung cũ.
- `ⓘ N ý bỏ qua`: mở danh sách ý bị skip kèm lý do. Mỗi ý có `Khôi phục`, khi đó ý được thêm thành block riêng ở cuối mục gần nhất.
- Trạng thái:
  - **Loading:** skeleton cả bài (tiêu đề mục + 3 khối), nút `Dùng bản thô` hiện ngay.
  - **Abot lỗi, timeout 25s hoặc `404`:** banner tiếng Việt cùng chế độ thô. Bản thô cũng hiển thị dạng cả bài, các `<p>` mới tô nền ở cuối bài, đúng với cách ghi hiện tại.
  - **Mọi ý bị skip:** empty state "Bài đã có đủ các ý này" kèm `Lưu trữ thay vì Tổng hợp`.
  - **`create_lesson`:** bài chưa có gì, nên mọi mục đều mới và mở sẵn, chip đếm vẫn chạy.
- **Lối tắt 1 tin: nhấn giữ nút `Lưu / Đã lưu`** trong `NewsDecisionBar` (Reader).
  - Điều kiện hiện: bài `isSaved && ingestStatus === "ready" && !archivedAt`.
  - Kích hoạt: giữ 500ms (pointer timer, có rung nhẹ `navigator.vibrate(10)` nếu có) hoặc sự kiện `contextmenu` (chuột phải, phím Menu/Shift+F10). Cả hai mở menu nhỏ neo vào nút, gồm `→ Đưa vào Lesson` và `Mở nguồn gốc`. Chọn `→ Đưa vào Lesson` mở `ProcessNewsSheet` với `initialItemIds=[id]`, `initialStep="synthesize"`.
  - Nhấn giữ **không** được kích hoạt toggle lưu. Thả tay trước 500ms thì vẫn là bấm thường. Kéo ngón > 10px thì huỷ timer.
  - Nút có `aria-haspopup="menu"` và `aria-description` "Nhấn giữ để đưa vào Lesson". Giao diện bottom bar 50/50 và toolbar không đổi.

### 2.6. Đo KPI

- UI đếm `editedBlocks + removedBlocks` trên `totalBlocks` và gửi kèm `process-batch` (`draftMeta: { traceId, totalBlocks, editedBlocks, removedBlocks, restoredSkipped }`).
- Sau khi transaction xong, route gọi `after()` → hàm mới `createDraftEditScore(traceId, editRatio)` trong `lib/ai/langfuse.ts`. Score name `news_draft_edit_ratio`. Không đụng `createFeedbackScore` hay luồng 👍/👎. `traceId` null thì bỏ qua.

---

## 3. Tiến độ Batch / Spec (`Living Progress`)

Mỗi batch tự đứng được: batch sau chưa lên thì hệ thống vẫn chạy đúng như trước.

| Spec | Nhánh | Nội dung | Phụ thuộc | `deploy_steps` | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [`TASK-news-factory-001`](./specs/TASK-news-factory-001.md) | `feat/news-factory` | Abot `news_lesson_draft.py` + `/internal/draft-news-lesson` + schemas Pydantic + pytest (validate, retry, skipped, escape) | — | Deploy `roadmap-rag-assistant` trước Next.js | `COMPLETED` |
| [`TASK-news-factory-002`](./specs/TASK-news-factory-002.md) | `feat/news-factory` | `lib/provenance/lesson-merge.ts` (`insertIntoH2Section`, `renderDraftHtml`), `DraftResultSchema` + mở rộng `ProcessBatchRequestSchema` (`draft?`, `draftMeta?`), route `POST /api/news/draft-lesson` (fallback `raw` khi lỗi/404, trả kèm `lessonContent`), nhánh `draft` trong `process-batch`, `createDraftEditScore`; unit + route test | `001` (route có fallback nên merge trước được) | Không | `COMPLETED` |
| [`TASK-news-factory-003`](./specs/TASK-news-factory-003.md) | `feat/news-factory` | `LessonDraftPreview.tsx` (cả bài, tô khối mới, thu gọn mục cũ, chip nhảy) + Bước 3 trong `ProcessNewsSheet.tsx` + `newsService.draftNewsLesson`; test `news-process-sheet.test.tsx`; manual test mới trong `tests/manual/news-inbox.md` | `002` | Không | `COMPLETED` |
| [`TASK-news-factory-004`](./specs/TASK-news-factory-004.md) | `feat/news-factory` | Nhấn giữ `Lưu / Đã lưu` trong `NewsDecisionBar` → menu `→ Đưa vào Lesson` → `ProcessNewsSheet` (`initialItemIds`, `initialStep`); gỡ `AddToLessonSheet.tsx`, `app/api/news/[id]/integrate/route.ts`, `integrateNewsItem` trong `newsService.ts` và test liên quan; đồng bộ `cris-code-intel` (`FLOW_NEWS_ADD_TO_LESSON`) + docs | `003` | Không | `COMPLETED` |

**File chạm tới (≈ 16, vượt ngưỡng 8):**
- Python (4): `news_lesson_draft.py` (mới), `api/routes.py`, `api/schemas.py`, `tests/test_news_lesson_draft.py` (mới).
- Next.js (13): `lib/provenance/{lesson-merge.ts (mới), lesson-draft.ts (mới), schemas.ts, integrate.ts}`, `app/api/news/draft-lesson/route.ts` (mới), `app/api/news/process-batch/route.ts`, `lib/ai/langfuse.ts`, `logic/news/newsService.ts`, `components/news/{ProcessNewsSheet.tsx, LessonDraftPreview.tsx (mới), NewsDecisionBar.tsx, NewsReaderPanel.tsx, NewsFeedClient.tsx}`; xoá `AddToLessonSheet.tsx`, `[id]/integrate/route.ts`. `markers.ts` chỉ đọc.
- Kèm theo: tests, `.agents/skills/cris-code-intel/data/cris-workspace-map.json`, `docs/code-intel/CRIS_WORKSPACE_MAP.md`, `tests/manual/news-inbox.md`.
- Không có migration, ENV mới hay dependency mới (`+0`).

**Verify mỗi batch:**
- Next.js: `yarn tsc --noEmit -p .` · `yarn lint` · `yarn test` · `yarn doctor --since HEAD --check` · `yarn intel status` (batch 004)
- Python: `cd roadmap-rag-assistant && .venv/bin/python -m pytest -q` · `.venv/bin/python -m evals router-check`

**Test bắt buộc:**
- **Happy path:** `append_to_lesson` vào bài có 3 H2, nháp chèn vào H2 thứ 2. Kiểm HTML ra đúng vị trí, marker cũ của mục đó còn nguyên, số `KnowledgeProvenance` bằng số id được dùng.
- **Lỗi:**
  - Abot trả `statementIds` lạ: Next.js trả `raw`.
  - Abot timeout hoặc `404`: trả `raw`.
  - `draft` gửi lên chứa id ngoài `sources`: `400`.
  - Mọi ý bị skip: `409 NOTHING_TO_INTEGRATE`.
- **Edge:**
  - H2 đích bị đổi tên giữa lúc nháp và lúc chốt: tạo H2 mới, trả `relocatedSections`.
  - Lesson rỗng hoặc chỉ có template: coi như `create`.
  - H2 trùng tên: chèn vào H2 đầu tiên khớp.
  - Text chứa `<script>`: phải được escape.
  - Không gửi `draft`: chạy như cũ (test hồi quy của `process-batch` hiện có phải còn xanh).
- **Manual (mobile 375px):** chọn 3 tin → nháp → sửa 1 khối, bỏ 1 khối, khôi phục 1 ý skip → chốt → mở Lesson, kiểm `On this page` có mục mới và Provenance Chip đúng nguồn.

---

## 4. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

**Kết luận:** 🟡 **CẢI THIỆN / ĐIỀU CHỈNH (CONDITIONAL)**. Nên làm, với điều kiện giữ đúng 3 điều chỉnh: Abot trả JSON chứ không trả HTML; chèn vào mục chứ không thay thế mục; Next.js là bên duy nhất ghi DB.

| Kiểm tra | Trạng thái | Chi tiết / Yêu cầu đồng bộ |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | `Tuân thủ` | ADR-0002: route mới gọi `requireWriteAccess`. ADR-0006 và Bất biến 4: không index tin. ADR-0011: chỉ chạy khi Owner bấm, không có hàng đợi nền. ADR-0016: suy luận đối chiếu Lesson nằm ở Abot, worker không đổi. ADR-0017 và Bất biến 0, 2, 5: marker UUID rỗng do Next.js sinh, chèn không xoá. ADR-0010: `status` giữ như hiện tại |
| **Glossary** | `Tuân thủ` | Dùng Topic, Section, Lesson, News Item, Provenance. UI: `Bản nháp`, `Mục`. Không dùng `article`, `citation`, `layer`, `category` |
| **Dual-Service / RAG** | `Bắt buộc` | Endpoint FastAPI mới và schema Pydantic khớp Zod. Deploy Python trước, Next.js fallback `raw` khi `404` (giống `match-batch`). `notifyRoadmapChanged()` giữ nguyên sau commit |
| **Database & Turso** | `Không` | Không đổi schema |
| **Observability** | `Bắt buộc` | Prompt `abot-news-lesson-draft` trong registry. Score `news_draft_edit_ratio` |
| **Code Intel & Doctor** | `Bắt buộc` | Cập nhật `FLOW_NEWS_ADD_TO_LESSON` (thêm chặng draft, bỏ `AddToLessonSheet`). Doctor `--scope next` có sẵn 1 risk `BE-QUERY-IN-LOOP` ở `lib/news/queries.ts:225`, ngoài các file plan này chạm nên để lại |

**Impact:** phiên lập plan không có GitNexus MCP, còn `yarn intel impact` chưa được CLI hỗ trợ. Caller dưới đây lấy bằng `grep` nên **không thay được impact analysis đầy đủ**. Executor phải chạy `gitnexus_impact` trước khi sửa từng symbol.
- `buildStatementsHtml`: `process-batch`, `[id]/integrate`, 4 test. Plan giữ nguyên hàm này. → LOW
- `ProcessBatchRequestSchema` / `process-batch`: `ProcessNewsSheet`, `newsService.processNewsBatch`, test. Chỉ thêm trường tuỳ chọn. → MEDIUM (luồng ghi Lesson)
- `ProcessNewsSheet`: `NewsFeedClient`, test. → MEDIUM
- `NewsDecisionBar`: `NewsReaderPanel` (mount), `NewsCard` + `NewsFeedClient` (chỉ import helper/type). Chỉ thêm prop tuỳ chọn. → LOW–MEDIUM (nút Lưu là thao tác chính của Inbox, phải giữ nguyên hành vi bấm thường)
- `AddToLessonSheet`, `[id]/integrate`: không có caller UI (chỉ còn test và manual doc). → LOW
- `merge_h2_section`: không đổi

---

## 5. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | Trọng tâm News Factory | Nâng **chất lượng Lesson** ở bước Tổng hợp, giữ các màn hiện có, không làm pipeline/màn mới | `2026-12-01`: Flow 2+ đã đủ, chỗ yếu là nội dung ghi vào |
| 2 | Vai trò Abot | **Viết nháp, Owner duyệt**: gộp ý, chèn đúng mục, giữ Provenance từng câu | `2026-12-01`: Human-in-the-loop (PLAN-knowledge-acquisition) |
| 3 | Nhịp xử lý | **Batch tuần + lối tắt 1 tin**, dùng chung một bước Tổng hợp | `2026-12-01`: Reader lại có lối vào Lesson nhưng ẩn sau nhấn giữ (QĐ 8), nên giao diện của Quyết định 1 trong `PLAN-news-weekly-process` không đổi |
| 4 | KPI | **Lesson đọc liền mạch**, đo bằng `editRatio` của bản nháp | `2026-12-01` |
| 5 | Gỡ `AddToLessonSheet` + `/api/news/[id]/integrate` | **Gỡ cả hai** ở Batch 004, cùng `integrateNewsItem` và test liên quan | `2026-12-01`: mồ côi, trùng `process-batch`; còn một đường ghi duy nhất |
| 6 | Bước 3 hiển thị gì | **Cả bài sau khi ghép, tô khối mới**. Mục cũ không đổi thì thu gọn, chip `N đoạn mới ↓` để nhảy | `2026-12-01`: Owner thấy đoạn mới nằm trong ngữ cảnh của bài, đúng với KPI đọc liền mạch |
| 7 | Sửa một khối | **Bottom sheet `⋯`** (Sửa đoạn / Đổi mục / Bỏ khối). Không có lệnh nhờ Abot viết lại từng khối | `2026-12-01`: không thêm LLM call |
| 8 | Vị trí lối tắt 1 tin | **Nhấn giữ nút `Lưu / Đã lưu`** (cùng `contextmenu` cho chuột và bàn phím) mở menu `→ Đưa vào Lesson` | `2026-12-01`: không thêm nút. Đổi lại thì khó khám phá (xem Mục 6) |

---

## 6. Phát hiện Thực tế & Ghi chú

- `AddToLessonSheet.tsx` không còn component nào import. `integrateNewsItem` (`logic/news/newsService.ts:170`) cũng không có caller UI.
- `merge_h2_section` (`lesson_content.py:418`) thay thế cả mục H2 nên không an toàn với marker Provenance. Đây là lý do News Factory dùng hàm chèn riêng ở Next.js.
- Giả định dễ vỡ nhất: **LLM trả `statementIds` và `placement` đúng**. Nếu sai: validate → retry strict → `raw`. Owner luôn chốt được, chỉ là mất chất lượng. Nếu tỉ lệ rơi về `raw` > 20% trong 2 tuần đầu (đo bằng log của `draft-lesson`), xem lại prompt trước khi làm thêm gì khác.
- Nhấn giữ khó khám phá: nếu sau 2 tuần Owner vẫn chủ yếu dùng Process tuần mà không dùng lối tắt, cân nhắc thêm gợi ý một lần (toast lần đầu mở Reader của bài `Đã lưu`). Hiện **không làm**, theo QĐ 8.
- iOS Safari không phát `contextmenu` khi nhấn giữ. Vì vậy cần pointer timer riêng, không chỉ dựa vào `contextmenu`. Nhấn giữ cũng không được làm lộ menu callout/chọn chữ của hệ điều hành (`-webkit-touch-callout: none`, `select-none` trên nút).
- Rollback: revert Next.js là đủ, không có dữ liệu cần dọn (không có migration). Lesson đã ghi theo cấu trúc mới vẫn là HTML hợp lệ.
