# PLAN: Nâng cấp Tóm tắt News đa chiều, Preset Resummarize & Đại tu Process Tuần

- **Trạng thái:** `PROPOSED` (đã qua tiền kiểm `/cris-how-to-sync`, chưa triển khai; Dev cover ở phiên sau)
- **Ngày lập:** 2026-12-04
- **Phạm vi liên quan:** `private-news`, `roadmap-assistant-abot`, `roadmap-learning`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`PLAN-news-factory.md`](./PLAN-news-factory.md), [`PLAN-news-weekly-process.md`](./PLAN-news-weekly-process.md), [`BACKLOG.md`](./BACKLOG.md)

---

## 0. Ràng buộc kiến trúc bất biến (khóa chặt trước khi code)

- **ADR-0016**: `news-ingest-worker` chỉ xử lý & tóm tắt nội tại từng `News Item`; tuyệt đối không gọi Abot hay đọc catalog `Topic`/`Lesson`.
- **ADR-0017**: Mọi block cấu trúc mới (`paragraph` | `bullet_list` | `callout` | `code`) khi ghép vào `Lesson` vẫn phải gắn `<span data-provenance-ref="<uuid>">` ẩn với `Visitor`, không nhúng URL nguồn trực tiếp vào HTML `Lesson`.
- **ADR-0020**: Bản nháp `Lesson` từ `News Item` giữ cách ly `include_owner_memory=False`; chỉ đưa `personalNote` của chính `News Item` được chọn vào ngữ cảnh đầu vào.
- **ADR-0022**: `/p/<token>` chỉ mở allowlist `whyItMatters` và `caveats` (từ `summaryMeta`), không lộ `signalLevel`, `personalNote`, `tags`, `NewsSource` hay `Provenance`.
- **Tương thích ngược**: Toàn bộ cột DB mới đều nullable (`TEXT`), toàn bộ field payload mới đều optional để deploy `news-ingest-worker` / `roadmap-rag-assistant` và Next.js không gãy lẫn nhau.
- **Kiểm soát YAGNI**: Không chạy multi-agent trên worker (chỉ map-reduce nhẹ tối đa 3 chunk khi văn bản > `24k` ký tự; chỉ retry 1 lần khi post-validator bắt lỗi rõ). Không auto-commit vào Lesson (giữ HITL). Dùng từ **"Cụm đề xuất"** cho nhóm `News Item` ở Bước 1, không gọi `Section`/`Group` lẫn với `Section` của `Topic` (`ADR-0009`).

---

## 1. Chẩn đoán hiện trạng & 3 Trụ nâng cấp

### Trụ 1 & Trụ 2 — Tóm tắt News đa chiều & Preset "Tóm tắt lại"
1. **Tiền xử lý & cắt ngữ cảnh theo cấu trúc** (`news_worker/extractors/cleaner.py`): thay cắt cơ học 3 lát `18k` ký tự bằng **structure-aware clipping** giữ nguyên heading (`H1..H3`), bảng số liệu/benchmark, code/CLI, `breaking`/`limitation`/`trade-off`; nâng ngân sách lên `24_000` ký tự và map-reduce tối đa 3 chunk khi dài hơn.
2. **Source-profile prompts** (`news_worker/summarizer.py`): khung prompt theo `(platform, extraction_method, domain, url)` (GitHub release, GitHub repo, arXiv/PDF, video/short, opinion/thread).
3. **Cấu trúc bản tóm tắt giàu hơn** (`NewsItem.summaryMeta`): `{ whyItMatters, caveats, codeOrCommands, signalLevel, preset }`, đồng thời nới giới hạn takeaway (`320` ký tự) và cắt theo ranh giới câu/từ thay vì cắt cụt giữa chữ.
4. **Post-validation + 1-shot repair & Langfuse** (`news_worker/summarizer.py`): tự kiểm tỉ lệ tiếng Việt, lặp `tldr` (≥ 0.8), mở bài AI-slop; retry tối đa 1 lần; thêm optional Langfuse tracing (fail-open).
5. **Preset "Tóm tắt lại"** (`IngestJob.preset` = `balanced` | `deep_technical` | `actionable`): đọc lại `rawText` snapshot từ R2 Private (hoặc fallback reingest) qua menu preset ở `NewsReaderPanel`.

### Trụ 3 — Đại tu Process Tuần & Bản nháp cấu trúc
1. **Bước 1 (`Shortlist`) phẳng, khó xử lý theo cụm**: chuyển sang **Cluster Cards** mặc định (tự gợi ý Abot khi mở hoặc nút chạy lại), nút `Xử lý cụm này →` 1 chạm, nút `Lưu trữ tất cả (N)` 1 chạm cho `Tham khảo / Ngoài K-Hub`, cảnh báo khi tick trộn ≥ 2 `Topic` khác nhau, thanh tiến độ phiên và lưu nháp phiên vào `sessionStorage`.
2. **Bỏ quên `personalNote` & chưa nối trọn `contradicts`**: nạp thêm `personalNote` và `summaryMeta.caveats` vào `statement-dedupe.ts` / `draft-lesson`; hiển thị `contradictionWarning` và cho chọn `relates` vs `contradicts` khi liên kết `Lesson` ở `process-batch`.
3. **Bước 2 (`Synthesize`) quá tải form**: thu gọn `Bản nén sang Lưu trữ (Compact)` sau toggle, thêm filter nhanh *Chỉ giữ ý chính* / *Bỏ chọn hết*, mở rộng Sheet trên desktop (`sm:max-w-2xl lg:max-w-4xl`), và thêm nút tường minh `→ Đưa vào Lesson` trên desktop toolbar của `NewsReaderPanel`.
4. **Bước 3 (`Bản nháp`) ép plain-text & thiếu steering**: mở rộng `DraftBlock` hỗ trợ `paragraph` | `bullet_list` | `callout` | `code` trong `news_lesson_draft.py` + `lesson-merge.ts` (gắn đủ `<span data-provenance-ref>`), hiển thị chip nguồn trên từng block ở `LessonDraftPreview`, và thêm ô **chỉ đạo Abot viết lại bản nháp** (`steeringInstruction`).
5. **Tách module UI**: chia nhỏ `components/news/ProcessNewsSheet.tsx` (~2,042 dòng) sang `components/news/process/*`.

---

## 2. Lộ trình 6 Batch triển khai

### Batch 1 — Schema, Migration v3 & Data Contracts
- **DB**: thêm `NewsItem.summaryMeta String?` và `IngestJob.preset String?` vào `prisma/schema.prisma`, `prisma/init-turso.sql`, script `scripts/add-news-summary-v3.ts` (`yarn db:news-summary-v3`), cập nhật fixture qua `yarn test:schema-sql`.
- **TS Contracts**: `lib/news/schemas.ts` (`SummarizePresetSchema`, `NewsSummaryMetaSchema`, `ResummarizeRequestSchema`, đưa `whyItMatters` & `caveats` vào `buildNewsSearchText`), `lib/news/ingest.ts` (`resummarizeNewsItem(id, preset)`, `claimNextIngestJob`, `completeIngestJob`), `app/api/news/[id]/resummarize/route.ts`.
- **Verify**: `yarn test:schema-sql --check`, `yarn db:news-summary-v3 --local`, `yarn tsc --noEmit -p .`, unit/route tests.

### Batch 2 — `news-ingest-worker/` đa chiều & Post-validator
- `news_worker/extractors/cleaner.py`: structure-aware clipping + map-reduce tối đa 3 chunk cho bài > `24k` ký tự.
- `news_worker/schemas.py`: `ClaimedJob.preset`, `CodeSnippetItem`, `SignalLevel`, `whyItMatters`, `caveats`, `codeOrCommands`, `signalLevel`, sentence-boundary trim (`320` ký tự).
- `news_worker/summarizer.py` & `processor.py`: source-profile prompts, preset modifier, post-validator + 1-shot repair retry, optional Langfuse generation span (fail-open).
- **Verify**: `cd news-ingest-worker && .venv/bin/python -m pytest -q`.

### Batch 3 — Reader UI, Preset "Tóm tắt lại" & `/p/<token>` allowlist
- `logic/news/newsService.ts`: `resummarizeNewsItem(id, preset?)`.
- `components/news/NewsReaderPanel.tsx` & `NewsCard.tsx`: hiển thị `signalLevel`, `whyItMatters`, `caveats` callout, `codeOrCommands` kèm Copy, menu chọn preset `Tóm tắt lại`, nút `→ Đưa vào Lesson` trên desktop, dọn `DS-ARBITRARY-VALUE` (`sm:text-[15px]`).
- `lib/publication/news-item-adapter.ts` & `PublicNewsItemView.tsx`: allowlist thêm `whyItMatters` và `caveats`.
- **Verify**: `yarn tsc --noEmit -p .`, `yarn test tests/unit/news-*.test.* tests/route/news-*.test.* tests/route/publication-*.test.*`.

### Batch 4 — Backend Process Tuần & Bản nháp cấu trúc
- `roadmap-rag-assistant/`: cập nhật `schemas.py`, `news_lesson_draft.py` (`abot-news-lesson-draft` `v1.1`, `steering_instruction` qua `escape_prompt_data`, structured blocks vẫn giữ `statement_ids`), `linking_advisor.py` (cải thiện phân cụm & `contradiction_warning`).
- Next.js: `lib/provenance/schemas.ts`, `lib/provenance/lesson-merge.ts` (`renderDraftBlocksHtml` theo `kind` kèm Provenance marker), `lib/provenance/lesson-draft.ts`, `lib/provenance/statement-dedupe.ts` (nạp `personalNote`/`caveats`, `detectMixedTopics`, majority `findAppendTarget`), `app/api/news/process-batch/route.ts` & `lib/provenance/integrate.ts` (hỗ trợ `relatedLessons[{ lessonId, type: "relates" | "contradicts" }]`).
- **Verify**: `cd roadmap-rag-assistant && .venv/bin/python -m pytest -q && .venv/bin/python -m evals validate && .venv/bin/python -m evals router-check` + `yarn test tests/route/news-process-batch-route.test.ts tests/route/news-draft-lesson-route.test.ts`.

### Batch 5 — Đại tu UX Process Tuần & Tách module
- Tách `components/news/ProcessNewsSheet.tsx` thành:
  - `components/news/process/useProcessSession.ts` (`sessionStorage` + tiến độ phiên)
  - `components/news/process/ShortlistClusterStep.tsx` (Cluster Cards, 1-click Archive Tham khảo, cảnh báo trộn Topic)
  - `components/news/process/SynthesizeStep.tsx` (Compact thu gọn, tag loại ý, `relates` vs `contradicts`, mở rộng Sheet desktop)
- Cập nhật `components/news/LessonDraftPreview.tsx`: render 4 block kind, chip nguồn Provenance trên từng block, thanh chỉ đạo lại Abot (`steeringInstruction`).
- **Verify**: `yarn tsc --noEmit -p .`, `yarn test tests/unit/news-process-sheet.test.tsx tests/unit/lesson-draft-preview.test.tsx tests/unit/news-feed-ui.test.tsx`.

### Batch 6 — Đồng bộ Docs, Code Intel & Full Verification Gate
- Cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json`, `docs/code-intel/CRIS_WORKSPACE_MAP.md`, `docs/DEPLOY_ENV.md` (biến Langfuse tuỳ chọn cho `news-ingest-worker`, lưu ý `yarn db:news-summary-v3 --apply`), `.handoff/BACKLOG.md`.
- Verification gate: `yarn tsc --noEmit -p .`, `npx eslint` trên scope thay đổi, `yarn test`, `yarn doctor --check`, `yarn test:schema-sql --check`, `yarn check:knowledge-index`, `yarn intel status`, `yarn agents:sync --check`, pytest & evals ở 2 service Python.

---

## 3. Checklist đồng bộ 3 pha (`cris-how-to-sync`)

- **Pha A (Pre-code):** Giữ `ADR-0016/0017/0020/0022`, không thêm từ cấm `GLOSSARY.md`.
- **Pha B (In-commit):** Schema + Turso script + `export-test-schema` · Next.js + Python worker + Python Abot (tương thích ngược) · `notifyRoadmapChanged()` trong `process-batch` (không reindex khi `resummarize`) · `DEPLOY_ENV.md` + `cris-workspace-map.json` (`yarn intel status` `🟢 OK`).
- **Pha C (`deploy_steps`):** Chạy `yarn db:news-summary-v3` (dry-run) $\rightarrow$ `yarn db:news-summary-v3 --apply` lên Turso $\rightarrow$ deploy `news-ingest-worker` & `roadmap-rag-assistant` trước/cùng Next.js $\rightarrow$ (tuỳ chọn) khai báo `LANGFUSE_*` cho `news-ingest-worker`.
