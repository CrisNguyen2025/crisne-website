# PLAN: Nâng cấp Tóm tắt News đa chiều, Preset Resummarize & Đại tu Process Tuần

- **Trạng thái:** `IMPLEMENTED` (Đã code & verify đủ 6 batch + hậu kiểm stress test Gói A–C ngày 2026-12-04 theo Q1–Q5 & R1–R6; đã chạy `yarn db:news-summary-v3 --apply` lên Turso; chuẩn bị push `main` và kiểm tra rollout Pha C / smoke test prod).
- **Ngày lập:** 2026-12-04 · **Verify với code:** 2026-12-04, `main` @ `6fcf3c7` (mục 4)
- **Phạm vi liên quan:** `private-news`, `roadmap-assistant-abot`, `roadmap-learning`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`PLAN-news-factory.md`](./PLAN-news-factory.md), [`PLAN-news-weekly-process.md`](./PLAN-news-weekly-process.md), [`BACKLOG.md`](./BACKLOG.md)

---

## 0. Ràng buộc kiến trúc bất biến (khóa chặt trước khi code)

- **ADR-0016**: `news-ingest-worker` chỉ xử lý & tóm tắt nội tại từng `News Item`; tuyệt đối không gọi Abot hay đọc catalog `Topic`/`Lesson`.
- **ADR-0017**: Mọi block cấu trúc mới (`paragraph` | `bullet_list` | `callout` | `code`) khi ghép vào `Lesson` vẫn phải gắn `<span data-provenance-ref="<uuid>">` ẩn với `Visitor`, không nhúng URL nguồn trực tiếp vào HTML `Lesson`. Với block `code`, marker đặt ở thẻ `<p>` ngay sau `</pre>` để Lexical `CodeNode` không làm rơi `ProvenanceNode`, và `stripProvenanceMarkers` dọn thẻ `<p></p>` rỗng cho `/p/<token>`.
- **ADR-0020**: Bản nháp `Lesson` từ `News Item` giữ cách ly `include_owner_memory=False`; **cấm tuyệt đối** đưa `personalNote` vào danh sách statement hoặc vào prompt `draft-lesson` (vì `Lesson` public được qua `/p/<token>`). Chỉ nạp `summaryMeta.caveats` vào `statement-dedupe.ts`; `personalNote` chỉ hiển thị chỉ-đọc trong UI Bước 2 để Owner đối chiếu bằng mắt.
- **ADR-0022**: `/p/<token>` chỉ mở allowlist `whyItMatters` và `caveats` (parse từ `summaryMeta`), không lộ `signalLevel`, `preset`, `codeOrCommands`, `personalNote`, `tags`, `NewsSource` hay `Provenance`.
- **Tương thích ngược**: Toàn bộ cột DB mới đều nullable (`TEXT`), toàn bộ field payload mới đều optional; giữ `relatedLessonIds` song song `relatedLessons[{ lessonId, type }]`; deploy `news-ingest-worker` / `roadmap-rag-assistant` và Next.js không gãy lẫn nhau.
- **Kiểm soát YAGNI**: Không chạy multi-agent trên worker (chỉ map-reduce nhẹ tối đa 3 chunk khi văn bản > `24k` ký tự; chỉ retry 1 lần khi post-validator bắt lỗi rõ trong giới hạn wall budget `180s` với lease `12` phút). Không thêm dependency `langfuse` vào worker (chỉ giữ structured logging). Không auto-commit vào Lesson (giữ HITL), không thêm `steeringInstruction` (giữ QĐ7). Dùng từ **"Cụm đề xuất"** cho nhóm `News Item` ở Bước 1, không gọi `Section`/`Group` lẫn với `Section` của `Topic` (`ADR-0009`).

---

## 1. Chẩn đoán hiện trạng & 3 Trụ nâng cấp

### Trụ 1 & Trụ 2 — Tóm tắt News đa chiều & Preset "Tóm tắt lại"
1. **Tiền xử lý & cắt ngữ cảnh theo cấu trúc** (`news_worker/extractors/cleaner.py`): thêm `clip_content_structured` ưu tiên heading (`H1..H3`), bảng số liệu/benchmark, code/CLI, `breaking`/`limitation`/`trade-off` trong ngân sách `24_000` ký tự và `split_content_chunks` map-reduce tối đa 3 chunk khi dài hơn.
2. **Source-profile prompts** (`news_worker/summarizer.py`): khung prompt theo `(platform, extraction_method, domain, url)` (GitHub release, GitHub repo, arXiv/PDF, short video, opinion/thread, technical article).
3. **Cấu trúc bản tóm tắt giàu hơn** (`NewsItem.summaryMeta`): `{ whyItMatters, caveats, codeOrCommands, signalLevel, preset }`, đồng thời nới giới hạn takeaway lên `320` ký tự ở cả worker lẫn Next.js (`lib/news/schemas.ts:80` và `:198`) và cắt theo ranh giới câu/từ thay vì cắt cụt giữa chữ.
4. **Post-validation + 1-shot repair & Structured Logging** (`news_worker/summarizer.py`): tự kiểm tỉ lệ tiếng Việt, lặp `tldr` (≥ 0.8), mở bài AI-slop; retry tối đa 1 lần trong ngân sách tổng `180s`; log structured metadata (`profile`, `preset`, `chunks`, `retried`, `elapsed_ms`), không thêm SDK `langfuse`.
5. **Preset "Tóm tắt lại"** (`IngestJob.preset` = `balanced` | `deep_technical` | `actionable`): đọc lại `rawText` snapshot từ R2 Private (truyền kèm `NewsItem.extractionMethod` qua `ClaimedJob` để giữ đúng source profile) qua menu preset ở `NewsReaderPanel`.

### Trụ 3 — Đại tu Process Tuần & Bản nháp cấu trúc
1. **Bước 1 (`Shortlist`) phẳng, khó xử lý theo cụm**: giữ nút `"Abot gợi ý nhóm"` bấm thủ công (QĐ3) và khôi phục cache phiên qua `sessionStorage`; khi có kết quả từ Abot thì hiển thị dạng **Cluster Cards** (`Cụm đề xuất`), nút `Xử lý cụm này →` 1 chạm, nút `Lưu trữ tất cả (N)` 1 chạm cho `Tham khảo / Ngoài K-Hub`, cảnh báo khi tick trộn ≥ 2 `Topic` khác nhau, thanh tiến độ phiên.
2. **Nạp `caveats` & nối trọn `contradicts`**: nạp thêm `summaryMeta.caveats` (`kind: "caveat"`) vào `statement-dedupe.ts` (không nạp `personalNote` theo ADR-0020/ADR-0022; chỉ hiện `personalNote` chỉ-đọc ở UI Bước 2); map `contradictionWarning` từ Abot và cho chọn `relates` vs `contradicts` (`relatedLessons[{ lessonId, type }]`) ở `process-batch`.
3. **Bước 2 (`Synthesize`) quá tải form**: thu gọn `Bản nén sang Lưu trữ (Compact)` sau toggle, thêm filter nhanh *Chỉ giữ ý chính* / *Bỏ chọn hết*, mở rộng Sheet trên desktop (`sm:max-w-2xl lg:max-w-4xl`); giữ toolbar Reader theo QĐ1 & QĐ8 (không thêm nút `→ Đưa vào Lesson` lên desktop toolbar).
4. **Bước 3 (`Bản nháp`) ép plain-text**: mở rộng `DraftBlock` hỗ trợ 4 `kind` (`paragraph` | `bullet_list` | `callout` | `code`) trong `news_lesson_draft.py` + `lesson-merge.ts` (gắn đủ `<span data-provenance-ref>`), hiển thị chip nguồn trên từng block ở `LessonDraftPreview`. Giữ QĐ7, không làm `steeringInstruction`.
5. **Tách module UI**: chia nhỏ `components/news/ProcessNewsSheet.tsx` (~2,041 dòng) sang `components/news/process/*` (đủ 4 bước: `ShortlistClusterStep`, `ArchiveStep`, `SynthesizeStep`, `useProcessSession`, `types`).

---

## 2. Lộ trình 6 Batch triển khai

### Batch 1 — Schema, Migration v3 & Data Contracts
- **DB**: thêm `NewsItem.summaryMeta String?` và `IngestJob.preset String?` vào `prisma/schema.prisma`, `prisma/init-turso.sql`, script `scripts/add-news-summary-v3.ts` (`yarn db:news-summary-v3`), cập nhật fixture qua `yarn test:schema-sql`.
- **TS Contracts**: `lib/news/schemas.ts` (nâng takeaway max `240 → 320` tại cả `NewsSummaryOutputSchema` và `UpdateNewsItemSchema`, thêm `SummarizePresetSchema`, `NewsSummaryMetaSchema`, `ResummarizeRequestSchema`), `lib/news/dedupe.ts#buildNewsSearchText` & `lib/news/queries.ts` (đưa `whyItMatters` & `caveats` vào `searchText`), `lib/news/ingest.ts` (nâng lease 12 phút, mở rộng `resummarizeNewsItem(id, preset?)`, truyền `preset` và `extractionMethod` qua `ClaimedJob`, lưu `summaryMeta` trong `completeIngestJob`), mở rộng `app/api/news/[id]/resummarize/route.ts` nhận optional `preset`.
- **Verify**: `yarn test:schema-sql --check`, `yarn db:news-summary-v3 --local --apply`, `yarn tsc --noEmit -p .`, unit/route tests.

### Batch 2 — `news-ingest-worker/` đa chiều & Post-validator
- `news_worker/extractors/cleaner.py`: `clip_content_structured` (`24k` ký tự) + `split_content_chunks` (tối đa 3 chunk).
- `news_worker/schemas.py`: `ClaimedJob.preset`, `ClaimedJob.extractionMethod`, `CodeSnippetItem`, `SignalLevel`, `whyItMatters`, `caveats`, `codeOrCommands`, `signalLevel`, `_trim_sentence_boundary` (`MAX_TAKEAWAY_CHARS = 320`).
- `news_worker/summarizer.py` & `processor.py`: source-profile prompts, preset modifier, post-validator + 1-shot repair retry trong wall budget `180s`, structured logging (`+0` dependency), giữ `extractionMethod` cho fast path `summarize`.
- Dọn cảnh báo `PY-RUFF` / `PY-MYPY` tại `extractors/github.py` & `extractors/pdf_arxiv.py`.
- **Verify**: `cd news-ingest-worker && .venv/bin/python -m pytest -q`.

### Batch 3 — Reader UI, Preset "Tóm tắt lại" & `/p/<token>` allowlist
- `logic/news/newsService.ts` & `components/news/NewsFeedClient.tsx`: `resummarizeNewsItem(id, preset?)`.
- `components/news/NewsReaderPanel.tsx` & `NewsCard.tsx`: hiển thị `signalLevel`, `whyItMatters`, `caveats` callout, `codeOrCommands` kèm Copy, menu chọn preset `Tóm tắt lại`, nâng validator editor takeaway lên `320` ký tự, dọn `DS-ARBITRARY-VALUE` (`sm:text-[15px]`, `text-[13px]`), giữ toolbar desktop theo QĐ1/QĐ8.
- `lib/publication/news-item-adapter.ts` & `components/publication/PublicNewsItemView.tsx`: parse `summaryMeta` và chỉ trả allowlist `whyItMatters` + `caveats`, kèm test `/p/<token>` không lộ field nội bộ.
- **Verify**: `yarn tsc --noEmit -p .`, `npx vitest run tests/unit/news-feed-ui.test.tsx tests/route/publication-route.test.ts`.

### Batch 4 — Backend Process Tuần & Bản nháp cấu trúc
- `roadmap-rag-assistant/`: cập nhật `rag_service/api/schemas.py` (`MatchedLessonItem.contradiction_warning`, `DraftLessonBlock` 4 `kind`), `rag_service/domains/roadmap/news_lesson_draft.py` (`abot-news-lesson-draft` `v1.1`, validate cả `items`).
- Next.js: `lib/provenance/schemas.ts`, `lib/provenance/lesson-merge.ts` (`renderDraftBlocksHtml` theo 4 `kind` kèm Provenance marker), `lib/publication/lesson-adapter.ts` (`stripProvenanceMarkers` dọn `<p></p>` rỗng), `lib/provenance/lesson-draft.ts`, `lib/provenance/relations.ts` & `match-lessons.ts` (`contradictionWarning`), `lib/provenance/statement-dedupe.ts` (nạp `caveats` không nạp `personalNote`, `detectMixedTopics`, majority `findAppendTarget`), `app/api/news/process-batch/route.ts` & `lib/provenance/integrate.ts` (hỗ trợ `relatedLessons[{ lessonId, type }]` song song `relatedLessonIds`).
- **Verify**: `cd roadmap-rag-assistant && .venv/bin/python -m pytest -q && .venv/bin/python -m evals validate && .venv/bin/python -m evals router-check` + `npx vitest run tests/unit/lesson-merge.test.ts tests/unit/statement-dedupe.test.ts tests/route/news-process-batch-route.test.ts tests/route/news-draft-lesson-route.test.ts`.

### Batch 5 — Đại tu UX Process Tuần & Tách module
- Tách `components/news/ProcessNewsSheet.tsx` thành:
  - `components/news/process/types.ts`
  - `components/news/process/useProcessSession.ts` (`sessionStorage` + tiến độ phiên)
  - `components/news/process/ShortlistClusterStep.tsx` (giữ nút bấm Abot thủ công, Cluster Cards sau khi match, 1-click `Xử lý cụm này →`, 1-click Archive Tham khảo, cảnh báo trộn Topic)
  - `components/news/process/ArchiveStep.tsx`
  - `components/news/process/SynthesizeStep.tsx` (Compact thu gọn sau toggle, quick filter ý chính, hộp chỉ-đọc `personalNote`, `relates` vs `contradicts` + `contradictionWarning`, mở rộng Sheet desktop)
- Cập nhật `components/news/LessonIntegrationFields.tsx` (badge `Lưu ý / Hạn chế` cho `caveat`) và `components/news/LessonDraftPreview.tsx` (render 4 block `kind`, chip nguồn Provenance trên từng block, sửa `bullet_list` qua sheet `⋯`).
- **Verify**: `yarn tsc --noEmit -p .`, `npx vitest run tests/unit/news-process-sheet.test.tsx tests/unit/lesson-draft-preview.test.tsx tests/unit/news-feed-ui.test.tsx`.

### Batch 6 — Đồng bộ Docs, Code Intel & Full Verification Gate
- Cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json`, `docs/code-intel/CRIS_WORKSPACE_MAP.md`, `docs/DEPLOY_ENV.md` (lưu ý `yarn db:news-summary-v3 --apply` và thứ tự deploy, không thêm `LANGFUSE_*` cho worker), `.handoff/BACKLOG.md`.
- Verification gate: `yarn tsc --noEmit -p .`, `yarn eslint` trên scope thay đổi, `yarn test`, `yarn doctor --check`, `yarn test:schema-sql --check`, `yarn check:knowledge-index`, `yarn intel status`, `yarn agents:sync --check`, pytest & evals ở 2 service Python.

---

## 3. Checklist đồng bộ 3 pha (`cris-how-to-sync`)

- **Pha A (Pre-code):** Giữ `ADR-0016/0017/0020/0022`, không thêm từ cấm `GLOSSARY.md`, không thêm dependency ngoài.
- **Pha B (In-commit):** Schema + Turso script + `export-test-schema` · Next.js + Python worker + Python Abot (tương thích ngược) · `notifyRoadmapChanged()` trong `process-batch` (không reindex khi `resummarize`) · `DEPLOY_ENV.md` + `cris-workspace-map.json` (`yarn intel status` `🟢 OK`).
- **Pha C (`deploy_steps`):** Chạy `yarn db:news-summary-v3` (dry-run) $\rightarrow$ `yarn db:news-summary-v3 --apply` lên Turso $\rightarrow$ deploy `roadmap-rag-assistant` & **Next.js TRƯỚC** `news-ingest-worker` (để Next.js chấp nhận takeaway `320` ký tự và `summaryMeta`) $\rightarrow$ deploy `news-ingest-worker` sau cùng.

---

## 4. Kết quả verify với code & Câu hỏi mở

Đối chiếu ngày 2026-12-04 trên `main` @ `6fcf3c7`. Phần chẩn đoán hiện trạng ở mục 1 khớp với code (cắt 3 lát `18k` ở `cleaner.py:223`, takeaway `240` ký tự, `contradiction_warning` có ở `linking_advisor.py:547` nhưng Next.js chưa đọc, `DraftBlockSchema` chỉ có `text`, `ProcessNewsSheet.tsx` 2.041 dòng, `sm:text-[15px]` ở `NewsReaderPanel.tsx:578`). File test và ADR được nhắc đều tồn tại; Langfuse khớp `ADR-0003`/`ADR-0011`.

### 4.1. Câu hỏi mở cho Owner (đã chốt 2026-12-04)

| # | Vấn đề | Mâu thuẫn với | Quyết định đã chốt (2026-12-04) |
| :--- | :--- | :--- | :--- |
| Q1 | Nút `→ Đưa vào Lesson` trên toolbar desktop của `NewsReaderPanel` (Batch 3) | QĐ1 `PLAN-news-weekly-process` & QĐ8 `PLAN-news-factory` | **Giữ QĐ1 & QĐ8:** không thêm nút lên toolbar, giữ lối tắt nhấn giữ / chuột phải trên nút `Lưu / Đã lưu`. |
| Q2 | Cluster Cards mặc định, tự gọi Abot khi mở sheet (Batch 5) | QĐ3 `PLAN-news-weekly-process` | **Giữ nút `Abot gợi ý nhóm` thủ công:** khi bấm mới gọi API và hiển thị dạng Cluster Cards (có cache `sessionStorage`). |
| Q3 | `steeringInstruction` nhờ Abot viết lại bản nháp (Batch 4–5) | QĐ7 `PLAN-news-factory` | **Giữ QĐ7:** không làm `steeringInstruction` (không thêm LLM call), chỉ nâng cấp 4 structured blocks và sửa qua menu `⋯`. |
| Q4 | Nạp `personalNote` vào `draft-lesson` (Trụ 3.2, Batch 4) | `ADR-0020` dòng 21 & `ADR-0022` (`/p/<token>`) | **Không đưa `personalNote` vào statement hay prompt `draft-lesson`:** chỉ nạp `summaryMeta.caveats` và hiện `personalNote` riêng chỉ-đọc trên UI Bước 2. |
| Q5 | Thêm package `langfuse` cho `news-ingest-worker` (Batch 2) | Rule: không thêm dependency khi chưa hỏi | **Không thêm SDK `langfuse` vào worker (`+0` dependency):** chỉ giữ structured logging cho post-validator/retry. |

### 4.2. Bug / risk kỹ thuật cần sửa trong plan

- **R1 (bug):** Batch 2 nâng takeaway lên `320` ký tự ở worker, nhưng Next.js vẫn `max(240)` ở `lib/news/schemas.ts:80` (`NewsSummaryOutputSchema`) và `:198` (sửa tóm tắt inline), nên payload `complete` bị reject. Batch 1 phải nâng cả hai chỗ, và Pha C phải deploy Next.js **trước** worker.
- **R2 (risk):** Lease job là 10 phút (`lib/news/ingest.ts:24`). Map-reduce ≤ 3 chunk + 1 lần gộp + 1 lần repair, mỗi call timeout 90 giây (`summarizer.py:71`), cộng fallback Groq, có thể vượt lease (nhất là sau `whisper`), làm job bị requeue khi đang chạy; số call LLM cũng tăng 4–5 lần, dễ dính 429. Cần ngân sách thời gian tổng cho một job hoặc nâng lease.
- **R3 (risk):** Nhánh nhanh `summarize` ở `processor.py:36` ép method thành `article`/`description`, nên "Tóm tắt lại" bài video (`captions`/`whisper`) mất source profile. Cần truyền `NewsItem.extractionMethod` qua `ClaimedJob`.
- **R4 (risk):** `summaryMeta` là một cột JSON. `news-item-adapter.ts` phải parse rồi chỉ lấy `whyItMatters`, `caveats`, không trả cả object (lộ `signalLevel`, `preset`). Thêm test publication cho trường hợp này.
- **R5 (risk):** Đổi `relatedLessonIds: string[]` sang `relatedLessons[{ lessonId, type }]` là đổi contract `process-batch`. Cần ghi rõ giữ `relatedLessonIds` song song hay đổi client + server trong cùng một deploy. `contradiction_warning` của Abot cũng cần map thêm ở luồng `match-batch` phía Next.js.
- **R6 (risk):** Chưa định nghĩa shape block mới: `bullet_list` có `items[]` không, `code` có `language` không; `DraftBlockSchema.text` đang `max(600)` (`lib/provenance/schemas.ts:48`), dễ chật cho `code`. Cần chốt shape cho cả `schemas.ts` (Next.js) lẫn `rag_service/api/schemas.py`.

### 4.3. Sai mô tả (sửa khi triển khai)

- `app/api/news/[id]/resummarize/route.ts` và `resummarizeNewsItem` (`lib/news/ingest.ts:246`) đã có: Batch 1 là sửa (thêm `preset`), không tạo mới.
- `buildNewsSearchText` nằm ở `lib/news/dedupe.ts:74`, không phải `lib/news/schemas.ts`. Bài cũ không được tính lại `searchText` khi thêm `whyItMatters`/`caveats`.
- Schema Abot ở `roadmap-rag-assistant/rag_service/api/schemas.py`, không phải `roadmap-rag-assistant/schemas.py`.
- `ProcessNewsSheet` có 4 bước (`shortlist` / `archive` / `synthesize` / `draft`, `ProcessNewsSheet.tsx:59`); Batch 5 mới tách 2 component, thiếu bước `archive` và `draft`. Cluster pill (`TopicClusterPill`) đã có sẵn, Cluster Cards là nâng cấp từ đó.

---

## 5. Hậu kiểm Stress Test Abot ↔ Process News & Gia cố (Gói A–C, 2026-12-04)

Sau khi verify 6 batch ban đầu, kiểm tra tác động hai chiều + stress test trên Next.js và `roadmap-rag-assistant` phát hiện 7 điểm rủi ro (P0/P1/P2) và đã áp dụng đủ cả 3 gói gia cố:

- **Gói A (Ranh giới Schema & Lưu trữ cụm):**
  - Nâng `MAX_STATEMENTS_PER_INTEGRATION` `10 -> 14` ([lib/provenance/schemas.ts](../lib/provenance/schemas.ts)) khớp tối đa `8` takeaways + `4` caveats, bổ sung kiểm tra per-source vào `validateSynthesisForm` và 2-pass cap trong `statement-dedupe.ts`.
  - Thêm `appendBlockWithinCaps` trong `LessonDraftPreview.tsx` giữ trần `10` blocks/section (`MAX_BLOCKS_PER_SECTION`) & `6` sections (`MAX_DRAFT_SECTIONS`) khi khôi phục ý bị skip hoặc chuyển mục.
  - Bước 2 & 3 (`SynthesizeStep.tsx` / `ProcessNewsSheet.tsx`): hiển thị badge `"0 ý được chọn"` và checkbox nén luôn các bài trùng ý 100% sang Lưu trữ (`archiveNewsItems`, không tạo `KnowledgeProvenance` giả) khi chốt Lesson thành công.
- **Gói B (Nối `summaryMeta` sang Abot & Khử nghẽn Batch):**
  - Truyền `why_it_matters` + `caveats` (tùy chọn, tương thích ngược) sang `/internal/match-lessons`, `/internal/match-lessons-batch`, `/internal/suggest-news-groups`, và kèm `code_or_commands` sang `/internal/ask-news-context` (tuyệt đối không đưa `personalNote` vào `draft-lesson`).
  - Trong `linking_advisor.py`: đưa toàn bộ takeaways + caveats vào `signal_text`, mở rộng `_CONTRADICTION_RE` cho tiếng Việt (`loại bỏ`, `bỏ mặc định`, `bỏ hỗ trợ`, `phản bác`, `mâu thuẫn`, `ngược với`), pre-warm `query_vector` bằng `asyncio.to_thread` trước `hybrid_search` (không block event loop khi chạy `Semaphore(6)`), và fallback chấm điểm BM25 cho Lesson mới tạo đang chờ background embedding (`vectors_pending > 0`).
  - Client `useProcessSession.ts` đánh dấu `staleMatches` sau khi tạo/nối Lesson mới khi vẫn còn bài chờ xử lý, nhắc Owner bấm `"Abot gợi ý nhóm"` để làm mới toàn bộ gợi ý theo catalog mới nhất.
- **Gói C (Độ bền LLM Draft & Chống Prompt Injection):**
  - Chuẩn hóa alias `callout_tone` (`caution`/`warn` -> `warning`, `danger`/`critical` -> `error`, `tip`/`note` -> `info`) trong `DraftLessonBlock`, tự loại `statement_id` đã dùng trong `blocks` khỏi `skipped`, nới attempt timeout lên `19s` (trần `26s`) cho batch lớn + cho phép retry lần 2 nếu lần 1 timeout và còn `>= 7.5s`, và bọc `<khub_catalog>`/`<news_items>` kèm `escape_prompt_data` trong `_suggest_news_groups_internal`.
