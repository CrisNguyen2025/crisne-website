# PLAN: Lộ Trình Tổng Thể Đa Pha Cho Hệ Sinh Thái CGent & Cbot (Phase 0 → Phase 5)

- **Trạng thái:** `COMPLETED` (Đã hoàn thành toàn bộ `Phase 0 → Phase 5` trên nhánh `feat/cgent-master-roadmap`)
- **Ngày lập:** `2026-12-06` · **Cập nhật:** `2026-12-06`
- **Mốc codebase đối chiếu:** `main` @ `073d97a`
- **Phạm vi liên quan:** `roadmap-learning`, `roadmap-assistant-abot`, `knowledge-acquisition`, `storage-media`, `auth-security`, `observability`, `design-system`, `tooling`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/README.md`](../docs/README.md), [`.handoff/BACKLOG.md`](./BACKLOG.md), [`ADR-0024`](../docs/adr/0024-ordered-roadmap-sections.md), [`ADR-0025`](../docs/adr/0025-spaced-repetition-and-weekly-digest.md), [`ADR-0026`](../docs/adr/0026-github-connector-and-techstack-radar.md)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Chuẩn hoá và hoàn thiện toàn diện hệ sinh thái **CGent & Cbot** qua 6 Phase kế tiếp nhau: từ ổn định CI/bảo mật/tài nguyên (Phase 0), đo đếm đầy đủ chi phí LLM + đa nhà cung cấp giá rẻ + đại tu độ chính xác bộ định tuyến (Phase 1), hợp nhất hệ token thiết kế + gỡ 3 thư viện UI thừa + nâng cấp Chương có thứ tự (Phase 2), sổ cái migration Turso + cache embedding trên R2 + telemetry vận hành worker (Phase 3), mở rộng thu thập đa nguồn phi-RSS + chống link rot + cảnh báo tri thức mâu thuẫn (Phase 4), đến lịch ôn tập thích ứng FSRS-lite `/digest` và GitHub Techstack Radar `/radar` (Phase 5).

**Làm (In-Scope):**
- Phase 0 → Phase 5 theo bảng `Living Progress` bên dưới, kèm kiểm định độc lập (`verify-ci` + `cris-doctor` + `cris-code-intel`) ở cuối mỗi Phase.

**Không làm (Out-of-Scope):**
- Không chạm phạm vi đang khoá của **Cris AI** (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`) và giữ nguyên luồng 👍/👎 tại `app/api/chat/feedback/route.ts` & `lib/ai/langfuse.ts`.
- Không tự chạy lệnh ghi lên production database Turso (`--apply` trên remote); toàn bộ DDL mới được kiểm bằng SQLite test DB + `--check` và ghi rõ vào mục `Deploy Steps` cho Owner.

---

## 2. Tiến độ Batch / Phase (`Living Progress`)

| Phase | Phạm vi chính | ADRs liên quan | Phụ thuộc | Trạng thái |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | Ổn định Vitest/Node 22, bịt rò rỉ `/sitemap.xml` & `/robots.txt` & `llms.txt`, dọn snapshot R2 mồ côi khi purge, xoá `BE-QUERY-IN-LOOP` + `DEAD-KNIP`, đồng bộ `BACKLOG.md` | `ADR-0019`, `ADR-0022` | — | `DONE` (`e05d275`) |
| **Phase 1** | `UsageCallback` toàn cục + sửa đếm trùng `cache_read` + internal/worker telemetry, thêm provider `openai_compatible`, đại tu `IntentRouter` hạ mạnh `wrong_branch` (`91 → 53`) & `preview_violation` (`23 → 7`) | `ADR-0001`, `ADR-0004`, `ADR-0011` | Phase 0 | `DONE` (`73e9b23`) |
| **Phase 2** | Hợp nhất token `:root`/`.dark`, gỡ `antd`/`react-toastify` (→ semantic toast)/`motion`, namespace `--abot-*` hỗ trợ dark mode cho SDK, nâng cấp `RoadmapSection` có thứ tự | `ADR-0007`, `ADR-0010`, `ADR-0024` | Phase 0, Phase 3.1 | `DONE` (`b6932b5`) |
| **Phase 3** | Sổ cái `_MigrationHistory` (`scripts/db-migrate.ts`), sửa SHA-1 cache `hybrid.py` + đồng bộ cache embedding lên R2 private + incremental sync, hourly cron + live stats cho worker | `ADR-0005`, `ADR-0006`, `ADR-0023` | Phase 0 | `DONE` (`b946b46`) |
| **Phase 4** | Mở rộng `SourceDiscoveryJob` (`github_release`, `youtube_channel`, `web_changelog`), `snapshotR2Key` trên `KnowledgeProvenance` + `lazySummarize`, phát hiện `contradicts` & bài cũ | `ADR-0016`, `ADR-0017`, `ADR-0023` | Phase 1, Phase 3 | `DONE` (`968cf8f`) |
| **Phase 5** | Động cơ ôn tập thích ứng FSRS-lite + lệnh `/digest`, `OwnerConnector` (`provider="github"`) + Techstack Radar `/radar`, quan hệ `prerequisite` & bản đồ liên kết bài học | `ADR-0020`, `ADR-0021`, `ADR-0025`, `ADR-0026` | Phase 2, Phase 4 | `DONE` |

---

## 3. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

| Kiểm tra | Trạng thái | Chi tiết / Yêu cầu đồng bộ |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | `Tuân thủ` | Đã ban hành `ADR-0024` (thay `ADR-0009`), `ADR-0025`, `ADR-0026`; giữ chặt phân quyền `Owner`/`Visitor` và cổng `Preview -> ok`. |
| **Glossary** | `Tuân thủ` | Đã bổ sung `"chương"` vào `_Also_` của `Section` và cập nhật `Connector` trong `GLOSSARY.md`; không dùng từ cấm `_Avoid_`. |
| **Dual-Service / RAG** | `Bắt buộc` | Đồng bộ Zod ↔ Pydantic; `notifyRoadmapChanged()` cho thay đổi cấu trúc, không reindex khi chỉ đổi `status`/`nextReviewAt`. |
| **Database & Turso** | `Bắt buộc` | Cập nhật `prisma/schema.prisma`, `prisma/init-turso.sql`, `prisma/migrations-turso/*.sql` và pass `yarn test:schema-sql --check`. |
| **Code Intel & Doctor** | `Bắt buộc` | Cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json` + `CRIS_WORKSPACE_MAP.md`, pass `yarn intel status` & `yarn doctor --check`. |

---

## 4. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| `D1–D6` | Chốt toàn bộ đề xuất mặc định cho 6 Phase | `Follow suggest /goal` — áp dụng đầy đủ các phương án khuyến nghị `D1..D6` | `2026-12-06` |

---

## 5. Phát hiện Thực tế & Ghi chú Verify (`Surprises & Discoveries`)

- `msw@3.0.7` (`tests/setup/msw.ts`) hoạt động hoàn toàn ổn định dưới Node `v22.22.2` (`.nvmrc`); lỗi `AsyncHandlersController.reset` trước đó xuất phát từ phiên shell gọi nhầm Node `v20.19.3`.
- `GmailConnectorDialog.tsx` gọi `fetchStatus()` trong `useEffect` ngay lúc mount nên test cần chờ `findByRole("button", { name: "Dùng ngay" })` thay vì `getByRole` đồng bộ.
- `PATCH /api/v1/roadmaps/items/[id]` tự động tính chu kỳ ôn FSRS-lite (`computeFsrsNextReview`) ngay khi `markReviewed: true` hoặc `status` chuyển sang `"known"` mà không gọi `notifyRoadmapChanged()`, giữ nguyên tương thích 100% với contract `update_item(markReviewed=True)` hiện có của Abot.

---

## 6. Hướng dẫn Deploy Production cho Owner (`Deploy Steps`)

1. **Kiểm tra sổ cái Migration Turso (Dry-Run trước khi Apply):**
   - `yarn db:migrate:status` (kiểm tra danh sách `0000_baseline.sql` → `0003_phase5_fsrs_review.sql`).
   - Nếu DB production đã có baseline trước đó, đánh dấu baseline: `yarn db:migrate --baseline 0000_baseline.sql --apply`.
   - Xem dry-run cho `0001`..`0003`: `yarn db:migrate`, sau đó áp dụng thật: `yarn db:migrate --apply`.
2. **Thứ tự Deploy các Service:**
   - Bước 1: Deploy `roadmap-rag-assistant` (Render) để sẵn sàng `/digest`, `/radar`, đồng bộ cache embedding R2 và `UsageCallback`.
   - Bước 2: Deploy Next.js (Vercel) để mở các route mới (`/api/v1/roadmaps/embedding-cache`, `/api/v1/roadmaps/provenance/[id]/snapshot`, `/api/v1/connectors/github/*`, `GET/POST/PUT /api/v1/roadmaps/[slug]/sections`).
   - Bước 3: Deploy `news-ingest-worker` để kích hoạt `/internal/stats` và đa nguồn `SourceDiscoveryJob` (`github_release`, `youtube_channel`, `web_changelog`).
3. **Biến môi trường tuỳ chọn:**
   - `R2_PRIVATE_BUCKET_NAME` (cache vector gzipped + snapshot chống link rot), `CONNECTOR_ENCRYPTION_KEY` (32-byte key mã hoá token Gmail/GitHub), `OPENAI_COMPAT_*` (nếu bật provider LLM giá rẻ), GitHub Actions Secrets `CRON_SECRET` + `APP_BASE_URL` cho `.github/workflows/news-hourly-cron.yml`.
- `lib/r2-private.ts` lưu 2 object cho mỗi tin (`news-raw/<id>.txt` và `news-raw/<id>.signals.json`), nên bước purge `NewsItem` phải dọn cả hai key khi không có `KnowledgeProvenance` tham chiếu.
- `roadmap-rag-assistant/rag_service/core/retrieval/hybrid.py:58` đang cắt `_nfc(text)[:1000]` khi tạo khoá cache SHA-1, cần băm toàn văn để sửa nửa sau bài học dài vẫn cập nhật đúng embedding.
