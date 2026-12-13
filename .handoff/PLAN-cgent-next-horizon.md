# PLAN: Lộ Trình Chiến Lược Đa Pha Tiếp Theo Cho Hệ Sinh Thái CGent (Phase 6 → Phase 9)

- **Trạng thái:** `COMPLETED` (`Phase 6 → Phase 9` đã hoàn tất và merge vào `main`)
- **Ngày lập:** `2026-12-13` · **Cập nhật:** `2026-12-13`
- **Mốc codebase đối chiếu:** `main` @ `574e339`
- **Phạm vi liên quan:** `roadmap-learning`, `roadmap-assistant-abot`, `knowledge-acquisition`, `private-news`, `auth-security`, `observability`, `tooling`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/README.md`](../docs/README.md), [`.handoff/BACKLOG.md`](./BACKLOG.md), [`.handoff/PLAN-cgent-master-roadmap.md`](./PLAN-cgent-master-roadmap.md), [`.handoff/PLAN-cgent-mcp.md`](./PLAN-cgent-mcp.md), [`ADR-0025`](../docs/adr/0025-spaced-repetition-and-weekly-digest.md), [`ADR-0026`](../docs/adr/0026-github-connector-and-techstack-radar.md), [`ADR-0031`](../docs/adr/0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md), [`ADR-0032`](../docs/adr/0032-tiktok-source-crawl-since-and-opt-in-auto-summary.md)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Khảo sát hiện trạng thực tế của hệ sinh thái CGent (`Knowledge Hub`, `Cbot`, `News`) sau `PLAN-cgent-master-roadmap.md` (`Phase 0 → Phase 5`), `packages/cgent-mcp` và kiến trúc tách mặt phẳng Đọc / Ghi **Agent CQRS** (`ADR-0031`), qua đó thẩm định chống YAGNI cho 12 hạng mục cải tiến có bằng chứng mã nguồn và thiết lập lộ trình triển khai 4 pha kế tiếp (`Phase 6 → Phase 9`).

**Làm (In-Scope):**
- Khép kín vòng lặp hàng ngày `Mobile /news triage` → `IDE cgent-mcp chưng cất` → `FSRS /quiz & /digest` với `0` LLM write token phía server.
- Nâng chiều sâu đồ thị liên kết `Lesson` (`prerequisite` có hướng, `contradicts` chủ động) và độ chính xác truy xuất Hybrid RAG của `Cbot`.
- Dọn sạch khối mã `Change` CUD/draft dư thừa (Agent CQRS Pha 2 của `ADR-0031`) sau giai đoạn kiểm chứng Pha 1.
- Liên thông dữ liệu thực tế từ `GitHub Connector` và `Gmail Connector` với phễu `News Source` và `/news` Inbox.

**Không làm (Out-of-Scope & Bất biến khoá cứng):**
- **Agent CQRS (`ADR-0031`):** Tuyệt đối giữ `0` LLM write token phía server; `Cbot` (`roadmap-rag-assistant/`) giữ vai trò Read-only RAG & Ôn tập (`/quiz`, `/digest`, `/radar`), mọi thao tác biên soạn nội dung `Lesson` và `replace_h2` đi qua Coding Agent trên IDE + `packages/cgent-mcp`.
- **Phân quyền `Actor` (`ADR-0002`, `ADR-0017`, `ADR-0019`, `ADR-0022`):** Site chỉ dành riêng cho `Owner` trừ link `Publication` `/p/<token>`; cách ly tuyệt đối `Lesson Status`, lịch FSRS, `Owner Memory`, `Provenance` và `KnowledgeRelation` khỏi `Visitor` và `Publication`.
- **Ranh giới `news-ingest-worker` (`ADR-0016`, `ADR-0023`):** Worker Python chỉ trích xuất và dò URL thô, không chạm database và không đọc `Topic` hay `Lesson`.
- **Hạ tầng gọn nhẹ & Phạm vi khoá (`AGENTS.md`):** Không thêm dịch vụ hạ tầng trả phí cố định (dedicated Vector DB cluster, Redis/Kafka bắt buộc, headless browser nặng); không chạm phạm vi khoá của `Cris AI` (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`) và giữ nguyên hành vi luồng `Feedback` 👍/👎 tại `app/api/chat/feedback/route.ts` & `lib/ai/langfuse.ts`.

---

## 2. Tầm nhìn Vòng Phản hồi Tri thức Khép kín

Hiện tại ba mặt phẳng `News` (thu thập), `Knowledge Hub` (lưu trữ & biên tập qua MCP) và `Cbot` (truy xuất & ôn tập) đã vận hành ổn định độc lập nhưng còn 4 mối nối thủ công:
1. Sơ tuyển trên điện thoại (`/news`) phải chép lệnh vào clipboard điện thoại, chưa chảy thẳng sang hàng đợi chưng cất trên máy tính IDE.
2. Quan hệ `prerequisite` và `contradicts` trong bảng `KnowledgeRelation` bị mất chiều có hướng (do `canonicalLessonPair`) và chưa được đưa vào ngữ cảnh trả lời của `Cbot` hay hiển thị thành dải hành động trên trang chủ.
3. Lỗ hổng kiến thức phát hiện sau `/quiz` và các câu trả lời chưa đạt của `Cbot` chưa nối ngược về hàng đợi hành động IDE (`cgent_get_action_queue`) và `Golden Set`.
4. Danh sách phụ thuộc thực tế từ `GitHub Connector` (`/radar`) chưa gợi ý `News Source` (`github_release`) và chưa gắn độ ưu tiên cho `News Item` sát dự án đang chạy của `Owner`.

```mermaid
flowchart LR
    subgraph Capture ["1. Thu thập & Khử nhiễu (0-LLM Triage)"]
        Sources["News Source & Connector (RSS, GitHub, TikTok, YouTube, Gmail)"] --> Cluster["Gom cụm Sự kiện 0-LLM & SemVer Entity Key"]
        Cluster --> MobileNews["Mobile PWA /news (1-Tap Đẩy Hàng đợi IDE)"]
    end

    subgraph Compile ["2. Biên tập & Kiểm toán (IDE + cgent-mcp, 0 Server LLM)"]
        MobileNews -->|"ideStage + personalNote"| Queue["Action Queue (/api/v1/roadmaps/signals)"]
        Queue -->|"MCP Prompts + R2 rawText"| IDE["Coding Agent IDE (replace_h2 & Editorial Linter)"]
        IDE -->|"Atomic Tx + Provenance"| Hub[("Turso Knowledge Hub + Đồ thị DAG")]
    end

    subgraph Retain ["3. Truy xuất & Củng cố (Cbot Read-Only + Web Reader)"]
        Hub -->|"Index + Contradiction & Prereq Meta"| Cbot["Cbot Hybrid RAG (/quiz, /digest, /radar)"]
        Hub -->|"Owner Action Strip"| Reader["Topic & Lesson Reader"]
        Cbot -->|"Quiz Gaps & Trace Feedback"| Queue
    end
```

---

## 3. Tiến độ Đa Pha (`Living Progress`)

| Phase | Phạm vi chính | Hạng mục | ADRs liên quan / Dự kiến | Phụ thuộc | Trạng thái | Gate nghiệm thu |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Phase 6** | Khép vòng Mobile `/news` ↔ IDE `cgent-mcp` & chuẩn hoá đồ thị `prerequisite` có hướng | `NW-1`, `KH-3`, `KH-1`, sửa `loadPendingNewsCount` | `ADR-0026`, `ADR-0027`, `ADR-0031`, [`ADR-0033`](../docs/adr/0033-directed-prerequisite-dag-and-mobile-ide-distill-queue.md) | — | `DONE` | `tsc`, `lint`, `vitest`, `mcp:build`, `test:schema-sql --check`, `intel status`, `doctor --since HEAD --check` |
| **Phase 7** | Tín hiệu hành động chủ động trên Hub & gom cụm tin cùng sự kiện `0`-LLM | `KH-2`, `NW-2`, `KH-4` | `ADR-0017`, `ADR-0022`, `ADR-0025` | Phase 6 | `DONE` | `vitest` (test cách ly `Visitor` & `/p/<token>`), `doctor --since HEAD --check` (`0` lỗi `DS-*` mới trên file sửa) |
| **Phase 8** | Hoàn tất Agent CQRS Pha 2 & nâng cấp Graph/Contradiction-Aware `Cbot` RAG | `CB-1`, `CB-2`, `CB-3` | Cập nhật `ADR-0031` Pha 2 | Phase 6 | `DONE` | `pytest -q`, `evals validate`, `router-check`, `router.holdout`, `router.confuse`, `ruff check`, `vitest`, `doctor --since HEAD --check` |
| **Phase 9** | Liên thông hệ sinh thái `Connector` ↔ `News Source` (Techstack Watch & Gmail Newsletter) | `NW-3`, `CB-4`, `NW-4` | `ADR-0021`, `ADR-0023`, `ADR-0026`, [`ADR-0034`](../docs/adr/0034-gmail-newsletter-news-sync-and-techstack-watch.md) | Phase 7, Phase 8 | `DONE` | `vitest`, `pytest -q` (`rag` & `worker`), `intel status`, `doctor --since HEAD --check` |

```mermaid
flowchart TD
    P6["Phase 6: Vòng Mobile /news -> IDE MCP & Prerequisite DAG (KH-1, KH-3, NW-1)"]
    P7["Phase 7: Owner Action Strip & Gom cụm Sự kiện 0-LLM (KH-2, KH-4, NW-2)"]
    P8["Phase 8: Agent CQRS Pha 2 & Graph-Aware Cbot RAG (CB-1, CB-2, CB-3)"]
    P9["Phase 9: Liên thông Connector <-> News Source & SemVer Radar (NW-3, NW-4, CB-4)"]

    P6 --> P7
    P6 --> P8
    P7 --> P9
    P8 --> P9
```

---

## 4. Danh mục 12 Đề xuất Đạt chuẩn & Ma trận Đồng bộ (`cris-how-to-sync`)

### 4.1. Trụ cột 1: Knowledge Hub & `packages/cgent-mcp`

| Mã | Tên đề xuất | Kết luận `cris-how-to-sync` | Impact | Effort | Server LLM Token |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **`KH-1`** | Đồ thị `prerequisite` Có hướng (DAG) & Lộ trình Mở khoá `Lesson` | 🟡 **CẢI THIỆN** (bổ sung `ADR-0033` cho `ADR-0026`) | **High** | **S** | `0` |
| **`KH-2`** | `Owner Action Strip` trên Trang chủ & Banner Xử lý `contradicts` trên Reader | 🟢 **NÊN** | **High** | **M** | `0` |
| **`KH-3`** | `cgent-mcp` Workflow Prompts & Cờ Đọc Nguyên bản R2 (`includeRawText`) | 🟢 **NÊN** | **High** | **S** | `0` |
| **`KH-4`** | Bộ Kiểm toán Sức khoẻ Biên tập & Độ tươi `Lesson` (`Editorial Health Linter`) | 🟢 **NÊN** | **Medium** | **S** | `0` |

1. **`KH-1` — Đồ thị `prerequisite` Có hướng (DAG) & Lộ trình Mở khoá `Lesson`:**
   - *Bài toán & Bằng chứng:* Tại `lib/provenance/relations.ts:103-110`, hàm `canonicalLessonPair(a, b)` ép sắp xếp từ điển trên UUIDv7 và được gọi cho mọi `relationType` tại `app/api/v1/roadmaps/items/[id]/relations/route.ts:116` và `lib/provenance/integrate.ts:39`. Khi `Owner` tạo bài nền tảng *sau* bài nâng cao, chiều `fromLessonId -> toLessonId` của `prerequisite` bị đảo ngược; `components/roadmap/RelatedLessons.tsx:83-87` gắn cùng một nhãn `"Cần học trước"` cho cả hai chiều, và `app/api/v1/roadmaps/signals/route.ts:67-69` tổng hợp sai `prerequisiteIds`.
   - *Cơ chế:* Giữ `canonicalLessonPair` cho `relates` và `contradicts`; riêng `prerequisite` bảo toàn đúng chiều `fromLessonId (bài tiên quyết) -> toLessonId (bài phụ thuộc)`, thêm kiểm tra chống chu trình DAG trước khi `upsert`, và mở rộng `RelatedLessonDto.direction` (`"requires" | "unlocks" | "peer"`) để Reader phân tách **Cần học trước** (kèm chấm `Lesson Status`) và **Mở khoá bài tiếp theo**.
   - *Đồng bộ 3 pha:* Pre-code: ban hành `ADR-0033`; In-commit: sửa `relations.ts`, `relations/route.ts`, `integrate.ts`, `packages/cgent-mcp/src/tools/change-tools.ts`, `RelatedLessons.tsx`, `cris-workspace-map.json` (`0` đổi DDL Prisma); Post-merge: chạy script rà soát các cạnh `prerequisite` cũ trên Turso.

2. **`KH-2` — `Owner Action Strip` trên Trang chủ & Banner Xử lý `contradicts` trên Reader:**
   - *Bài toán & Bằng chứng:* `components/roadmap/PublicationHome.tsx:56-112` chỉ hiển thị số liệu `/news`, chưa đưa các tín hiệu của `ADR-0025` ra trang chủ. Đồng thời `loadPendingNewsCount()` tại `app/api/v1/roadmaps/signals/route.ts:79-89` lọc `{ archivedAt: null, ingestStatus: "ready" }` mà thiếu `isSaved: true` và `reviewStatus: { not: "dismissed" }` (lệch với `lib/news/queries.ts:35`), làm `/digest` và `cgent_get_action_queue` đếm sai số tin chờ chưng cất. Trên `LessonEditorialReader.tsx` và `TopicEditorialPage.tsx:92-137`, bài có `contradicts` chưa đóng không có cảnh báo đầu bài.
   - *Cơ chế:* Chuẩn hoá `loadPendingNewsCount()`, mở rộng `/api/v1/roadmaps/signals` trả `dueReviewLessons` và `staleLearningCount` (Owner-only), hiển thị **Owner Action Strip** 1 hàng trên `PublicationHome` (chỉ render khi `canWrite === true`, mở `/quiz` hoặc điều hướng tới bài cần xử lý) và callout `contradicts` đầu bài Reader kèm nút 1 chạm đánh dấu đã kiểm tra.
   - *Đồng bộ 3 pha:* Pre-code: không cần ADR mới; In-commit: cập nhật `signals/route.ts`, `PublicationHome.tsx`, `LessonEditorialReader.tsx`, `TopicEditorialPage.tsx`, tuân thủ `docs/design-system.md` và test cách ly `Visitor` / `/p/<token>`; Post-merge: không cần migration.

3. **`KH-3` — `cgent-mcp` Workflow Prompts & Cờ Đọc Nguyên bản R2 (`includeRawText`):**
   - *Bài toán & Bằng chứng:* `packages/cgent-mcp/src/tools/read-tools.ts:298-301` gọi `GET /api/news/[id]` chỉ nhận `tldr` + `takeaways`, chưa đọc được nội dung nguyên bản trên R2 (`news-raw/<id>.txt`). Đồng thời `packages/cgent-mcp/src/server.ts:35-38` chưa đăng ký `registerPrompt(...)` để đóng gói quy trình biên soạn chuẩn `cgent://contracts/editorial`.
   - *Cơ chế:* Thêm `includeRawText=true` (`maxChars` mặc định `12000`, đọc qua `getNewsRawText` trong `lib/r2-private.ts`) vào `GET /api/news/[id]` và `cgent_list_news`; đăng ký 3 MCP Prompts: `cgent-distill-saved`, `cgent-resolve-contradictions` và `cgent-fill-radar-gaps`.
   - *Đồng bộ 3 pha:* Pre-code: không; In-commit: cập nhật `app/api/news/[id]/route.ts`, `packages/cgent-mcp/src/{server,client,tools/read-tools}.ts`, chạy `yarn mcp:build` + unit test; Post-merge: không cần ENV mới.

4. **`KH-4` — Bộ Kiểm toán Sức khoẻ Biên tập & Độ tươi `Lesson` (`Editorial Health Linter`):**
   - *Bài toán & Bằng chứng:* `packages/cgent-mcp/src/editorial-contract.ts:39-71` chỉ kiểm tra bài lúc ghi mới, chưa có công cụ quét các `Lesson` cũ bị mỏng (`< 150` từ), thiếu heading `## H2`, có đoạn `> 900` ký tự (vượt `PASSAGE_CONTEXT_CHARS = 900` ở `roadmap-rag-assistant/rag_service/domains/roadmap/retrieval/engine.py:65`) hoặc tồn nhiều `orphans` `Provenance`.
   - *Cơ chế:* Thêm cờ `includeEditorialHealth?: boolean` trên `cgent_list_topics` tính chỉ số xác định (`0`-LLM) cho từng bài trong `Topic`.
   - *Đồng bộ 3 pha:* In-commit trong `packages/cgent-mcp` và test unit; `0` tác động DB/Python.

### 4.2. Trụ cột 2: Cbot (`Roadmap Assistant` — `roadmap-rag-assistant/`)

| Mã | Tên đề xuất | Kết luận `cris-how-to-sync` | Impact | Effort | Server LLM Token |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **`CB-1`** | Thi công Agent CQRS Pha 2: Tinh gọn `Cbot` Read-Only & Thu gọn `IntentRouter` | 🟢 **NÊN** | **High** | **M** | `0` (giảm RAM/cold-start) |
| **`CB-2`** | Graph-Aware & Contradiction-Aware Hybrid RAG + Lọc Tiền kiểm `topic_slug` | 🟢 **NÊN** | **High** | **M** | `0` thêm lượt gọi |
| **`CB-3`** | Khép vòng `/quiz` Gaps -> `Action Queue` IDE & `Feedback` 1 Chạm cho `Cbot` | 🟡 **CẢI THIỆN** (endpoint tách biệt khỏi Cris AI) | **Medium** | **S** | `0` |
| **`CB-4`** | Chuẩn hoá Truy vấn Đa ngữ `/gmail` & Đối chiếu Lệch Phiên bản SemVer trên `/radar` | 🟢 **NÊN** | **Medium** | **S** | `0` |

1. **`CB-1` — Thi công Agent CQRS Pha 2: Tinh gọn `Cbot` Read-Only & Thu gọn `IntentRouter`:**
   - *Bài toán & Bằng chứng:* `.handoff/BACKLOG.md:22` và `ADR-0031:29` ghi rõ Pha 2 sẽ gỡ mã CUD/draft dư thừa sau kiểm chứng Pha 1. Hiện `agent.py:181-192` vẫn nạp đầy đủ mixin ghi; `cris-doctor` báo `DEAD-KNIP` mới tại `logic/news/newsService.ts:263` (`draftNewsLesson`) và `PY-RUFF C901` tại `linking_advisor.py:411`; `evals/router/confuse_baseline.json:5` còn `53` ca `wrong_branch` do bộ nhãn router cũ.
   - *Cơ chế:* Gỡ các thành phần CUD/draft Python và `draftNewsLesson` TS, giữ lại nhánh xác nhận 3 trường lịch ôn FSRS-lite sau `/quiz`; thu gọn `IntentRouter` về 5 nhánh Read-only (`KNOWLEDGE_QUERY`, `QUIZ_REVIEW`, `CONNECTOR_QUERY`, `WRITE_REDIRECT_MCP`, `OUT_OF_SCOPE`) và cập nhật bộ evals + baseline `cris-doctor`.
   - *Đồng bộ 3 pha:* Pre-code: cập nhật trạng thái Pha 2 trong `ADR-0031`; In-commit: sửa Next.js + `roadmap-rag-assistant` + `evals/router/*` + `cris-workspace-map.json` + `.handoff/doctor/baseline.json`; Post-merge: deploy Python trước Next.js.

2. **`CB-2` — Graph-Aware & Contradiction-Aware Hybrid RAG + Lọc Tiền kiểm `topic_slug`:**
   - *Bài toán & Bằng chứng:* Tại `mcp_bridge.py:77-84`, lọc `topicSlug` chạy hậu kiểm sau khi lấy top `limit * 3` (45 kết quả) toàn cục, làm hụt kết quả ở `Topic` nhỏ. Tại `ingestion.py:15-37` và `engine.py:75-86`, `KnowledgeDocument` chưa đọc tín hiệu `contradicts` hay `prerequisite` từ `KnowledgeRelation`.
   - *Cơ chế:* Đẩy bộ lọc `topic_slug` vào tầng truy vấn SQLite FTS5 và vòng cosine của `HybridVectorStore` (`hybrid.py`); khi `Actor = Owner`, cache nhẹ bản đồ `contradicts` / `prerequisite` từ `/api/v1/roadmaps/signals` (không làm thay đổi chuỗi băm `_embedding_key` để không embed lại R2 cache) để `Cbot` cảnh báo bài đang chờ cập nhật và gợi ý bài nền còn ở `target`/`learning`.
   - *Đồng bộ 3 pha:* In-commit: sửa `hybrid.py`, `engine.py`, `mcp_bridge.py`, kiểm chứng `yarn eval:rag`; không đổi schema DB.

3. **`CB-3` — Khép vòng `/quiz` Gaps -> `Action Queue` IDE & `Feedback` 1 Chạm cho `Cbot`:**
   - *Bài toán & Bằng chứng:* Tại `quiz_commands.py:107-137`, `classify_quiz_gaps` tách được `concept_gaps` nhưng `CBOT_READONLY_MODE=true` tắt `pending_concept_promotion`, khiến lỗ hổng bài học không chuyển được sang IDE. Ngoài ra widget `Cbot` mới cho sao chép `traceId`, chưa có đánh dấu `Feedback` nhanh trên Langfuse `Trace` của `Cbot`.
   - *Cơ chế:* Ghi `OwnerActivityEvent` (`eventType = "quiz_concept_gap"`, `0` LLM) khi `/quiz` phát hiện `concept_gaps` và xuất mục `quizGaps` trong `POST /mcp/action-queue`; bổ sung `POST /api/roadmap-assistant/feedback` (`Owner`-only, tách hoàn toàn khỏi `app/api/chat/feedback/route.ts` của Cris AI) gắn tag lý do lên Langfuse `Trace` để kéo về `Golden Set` (`evals/datasets/_answer`).
   - *Đồng bộ 3 pha:* Pre-code: kiểm tra ranh giới `AGENTS.md` với Cris AI; In-commit: cập nhật `quiz_commands.py`, `mcp_bridge.py`, endpoint `Feedback` riêng cho `Cbot`, SDK widget, `cris-workspace-map.json`.

4. **`CB-4` — Chuẩn hoá Truy vấn Đa ngữ `/gmail` & Đối chiếu Lệch Phiên bản SemVer trên `/radar`:**
   - *Bài toán & Bằng chứng:* `extract_gmail_search_terms` tại `gmail_connector.py:58-72` truyền nguyên câu tiếng Việt `raw[:160]` vào tham số `q` của Gmail API làm trượt các email kỹ thuật tiếng Anh. Tại `techstack_radar.py:51-67`, `_matches_lesson_corpus` mới so tên gói, chưa phát hiện lệch phiên bản major (`next@16` vs `Lesson` về `Next.js 14`) như mục tiêu của `ADR-0026`.
   - *Cơ chế:* Chuẩn hoá từ khoá truy vấn Gmail (`0`-LLM: tách token kỹ thuật, lọc từ đệm tiếng Việt, đổi mốc thời gian sang `newer_than:*`); mở rộng `/api/v1/connectors/github/scan` trả `versionMajor` & `upgraded`, cho `analyze_techstack_radar` tách nhóm `version_drift`.

### 4.3. Trụ cột 3: News (`/news`, `/share`, `news-ingest-worker/`)

| Mã | Tên đề xuất | Kết luận `cris-how-to-sync` | Impact | Effort | Server LLM Token |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **`NW-1`** | Hàng đợi Chưng cất Xuyên Thiết bị (`Mobile /news -> IDE Distill Queue`) | 🟢 **NÊN** | **High** | **S** | `0` |
| **`NW-2`** | Khử Trùng Release Tag & Gom Cụm Tin Cùng Sự Kiện Đa Ngôn ngữ (`0`-LLM) | 🟢 **NÊN** | **High** | **M** | `0` |
| **`NW-3`** | Cầu nối Gợi ý `News Source` & Huy hiệu Độ ưu tiên từ GitHub Techstack `/radar` | 🟢 **NÊN** | **High** | **M** | `0` |
| **`NW-4`** | Cứng hoá `web_changelog` (`<time>`/JSON-LD + `crawlSince`) & Nạp Gmail Newsletter | 🟡 **CẢI THIỆN** (bổ sung `ADR-0034`) | **Medium** | **M** | `0` dò nguồn |

1. **`NW-1` — Hàng đợi Chưng cất Xuyên Thiết bị (`Mobile /news -> IDE Distill Queue`):**
   - *Bài toán & Bằng chứng:* `components/news/ProcessNewsSheet.tsx:131-147` và `components/news/process/types.ts:56-86` nối `/news` sang IDE bằng nút chép lệnh clipboard, gây đứt mạch khi `Owner` sơ tuyển trên điện thoại PWA và mở IDE trên máy tính sau đó.
   - *Cơ chế:* Lưu cấu trúc gọn `ideStage` (`stagedAt`, `targetTopicSlug`, `targetLessonId`, `note`) ngay trong cột JSON `NewsItem.summaryMeta` (`0` migration DB theo Quyết định `D2`); thêm nút 1 chạm **"Đẩy vào hàng đợi IDE"** trên Mobile/Web `/news` và bộ lọc `view = "staged"` trong `cgent_list_news` để MCP Prompt `cgent-distill-saved` kéo xử lý và tự gỡ cờ sau khi `cgent_distill_news_to_lesson` xong.
   - *Đồng bộ 3 pha:* Pre-code: đưa vào `ADR-0033` cùng `KH-1`; In-commit: sửa `lib/news/schemas.ts`, `lib/news/queries.ts`, `ProcessNewsSheet.tsx` / `NewsReaderPanel.tsx`, `packages/cgent-mcp/src/tools/read-tools.ts`, `cris-workspace-map.json`; Post-merge: deploy Next.js và build `cgent-mcp`.

2. **`NW-2` — Khử Trùng Release Tag & Gom Cụm Tin Cùng Sự Kiện Đa Ngôn ngữ (`0`-LLM):**
   - *Bài toán & Bằng chứng:* Tại `lib/news/dedupe.ts:146-157`, `extractGitHubEntityKey` trả `null` với mọi URL dạng `/releases/tag/<tag>` (`parts.length === 5`). `findPossibleTitleDuplicate` (`dedupe.ts:101-144`) chỉ so độ giống tiêu đề nên không gom được release tiếng Anh với video TikTok/YouTube phân tích tiếng Việt về cùng bản phát hành, và cột `possibleDuplicateOfId` (`prisma/schema.prisma:256`) chưa gom hiển thị trên `NewsFeedClient`.
   - *Cơ chế:* Mở rộng `extractCanonicalEntityKey` cho `github:<owner>/<repo>@<tag>`, `tiktok:<videoId>`, `x:<statusId>`, `crates:<crate>`, `gopkg:<module>`; thêm khoá gom cụm `(techEntityToken, normalizedSemVer)` trong 96h tận dụng `lib/news/versioning.ts` và render chip `+N góc nhìn cùng sự kiện` trên `NewsFeedClient`.

3. **`NW-3` — Cầu nối Gợi ý `News Source` & Huy hiệu Độ ưu tiên từ GitHub Techstack `/radar`:**
   - *Bài toán & Bằng chứng:* `OwnerConnector` (`provider = "github"`, `ADR-0026`) và `SourceDiscoveryJob` (`github_release`, `ADR-0023`) hoạt động tách rời: `SourcesManagerSheet.tsx` không đọc manifest repo của `Owner` để gợi ý nguồn theo dõi, và thẻ tin `/news` chưa đánh dấu mức sát với stack thật.
   - *Cơ chế:* Đọc danh sách dependency core từ `/api/v1/connectors/github/status` trong `SourcesManagerSheet` để gợi ý 1 chạm thêm `News Source` `github_release` (kèm `crawlSince = now`), đồng thời gắn badge `Đang dùng trong repo` và nâng thứ tự ưu tiên ở `ProcessNewsSheet`.

4. **`NW-4` — Cứng hoá `web_changelog` (`<time>`/JSON-LD + `crawlSince`) & Nạp Gmail Newsletter vào `/news`:**
   - *Bài toán & Bằng chứng:* `discover_web_changelog` tại `news-ingest-worker/news_worker/extractors/discovery.py:403-450` luôn trả `publishedAt = None` và quét toàn trang dễ dính link điều hướng đầu trang, không áp dụng được `crawlSince` (`ADR-0032`). Đồng thời các bản tin kỹ thuật nhận qua Gmail chưa có kênh opt-in vào `/news` để đọc tập trung và trích dẫn `Provenance`.
   - *Cơ chế:* Giới hạn vùng quét `<main>` / `<article>`, bóc `publishedAt` từ `<time datetime>`, JSON-LD `datePublished` hoặc URL date pattern để bật lọc `crawlSince` tại `lib/news/source-discovery.ts`; bổ sung luồng opt-in kéo email khớp `senderAllowlist` / Gmail label từ `OwnerConnector` (`provider = "gmail"`), lọc cứng OTP/giao dịch, lưu bản sạch lên R2 private với `origin = "gmail"` (giữ `news-ingest-worker` không chạm DB và không giữ OAuth token).

---

## 5. Danh mục "Bẫy YAGNI" (`🔴 KHÔNG NÊN` làm ở giai đoạn này)

1. **`🔴 KHÔNG NÊN #1` — Chuyển In-Memory Vector Store + R2 Cache (`ADR-0006`) sang Dedicated Vector DB ngoài (Pinecone / Qdrant Cloud / Weaviate):** Chiếm thêm chi phí cố định, độ trễ mạng và rủi ro lệch đồng bộ ở quy mô ~259 tài liệu/chunk hiện nay (ngay cả 2.500 chunks × 3072d chỉ tốn ~30 MB RAM, RRF `< 15ms`).
2. **`🔴 KHÔNG NÊN #2` — Bật Agent Tự động Viết hoặc Sửa `Lesson` chạy nền (Auto-Pilot không qua IDE):** Vi phạm `ADR-0031` (`0` server LLM write token) và mở lại bề mặt Indirect Prompt Injection từ nguồn tin/email ngoài vào kho `Lesson`.
3. **`🔴 KHÔNG NÊN #3` — Tách Bảng Flashcard Rời Từng Thẻ Kiểu Anki Đầy Đủ:** Đã bác bỏ tại `ADR-0025`; đơn vị học tập của CGent là `Lesson` 400–800 từ kèm `/quiz` Active Recall sinh trực tiếp trên nội dung hiện hành để không bị lệch kiến thức mỗi lần `replace_h2`.
4. **`🔴 KHÔNG NÊN #4` — Dựng Giao diện Đồ thị Mạng lưới 3D / Force-Directed Graph Toàn cục Kiểu Obsidian:** Phình bundle client, kém khả dụng trên màn hình dọc di động và lệch phong cách biên tập tối giản của `docs/design-system.md`.
5. **`🔴 KHÔNG NÊN #5` — Nhúng Headless Browser (Playwright/Chromium) vào `news-ingest-worker` để Cạo Feed Mạng Xã hội Đóng:** Ngốn `> 512MB–1GB` RAM trên container Render và nạp nhiễu cao thay cho cơ chế chọn lọc có chủ đích qua PWA `/share` + `yt-dlp`.

---

## 6. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định đã chốt (Theo bản duyệt của Owner) | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| **`D1`** | Thứ tự mở màn `Phase 6` vs dọn code `CB-1` | Triển khai tuần tự **`Phase 6 → Phase 7 → Phase 8 → Phase 9`**: khép vòng `Mobile /news -> IDE Distill Queue` + MCP Prompts + DAG `prerequisite` trước, dọn code CUD Pha 2 của `ADR-0031` tại Phase 8 | `2026-12-13` |
| **`D2`** | Lưu trạng thái `Mobile -> IDE Distill Queue` (`NW-1`) | Chọn phương án **`0` migration DB** cho Phase 6: lưu object gọn `ideStage` bên trong cột JSON `NewsItem.summaryMeta` sẵn có | `2026-12-13` |
| **`D3`** | Phạm vi nạp Gmail Newsletter (`NW-4`) ở Phase 9 | Giữ cả **cứng hoá `web_changelog`** lẫn **opt-in nạp Gmail Newsletter** theo `senderAllowlist` / label tại Phase 9, bắt buộc ban hành `ADR-0034` chốt lọc PII/OTP trước khi code | `2026-12-13` |

---

## 7. Baseline Sức khoẻ Codebase (`2026-12-13`, commit `574e339`)

- `yarn intel status`: **`🟢 OK`** — 6 Domains, 106 Entry Points, 25 Flows, 16 Data Models, 24 ADR Rules (`430` ref map + `101` ref docs khớp code).
- `yarn doctor --check`: **`0 bug` · `0 risk`** · `182 nit` (`15 DEAD-KNIP` gồm `logic/news/newsService.ts:263` `draftNewsLesson`, `2 PY-RUFF C901` tại `news-ingest-worker/news_worker/extractors/pipeline.py:452` và `roadmap-rag-assistant/rag_service/domains/roadmap/linking_advisor.py:411`, cùng `165 DS-*` nits nằm trong baseline).
