# PLAN: Lưu nguồn TikTok từ `/share`, lọc video theo mốc lưu & tự động tóm tắt về `/news`

- **Trạng thái:** `IMPLEMENTED` *(Chờ chạy manual test N27–N29 trên Android thật & deploy Next.js → `news-ingest-worker`)*
- **Ngày lập:** 2026-12-13 · **Cập nhật:** 2026-12-13
- **Mốc codebase đối chiếu:** `main` @ `7395e56`
- **Phạm vi liên quan:** `private-news` (`FLOW_NEWS_PWA_SHARE_TARGET`, `FLOW_NEWS_RSS_CRON_SYNC`, `FLOW_NEWS_INGEST_PIPELINE`)
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/adr/0016-news-ingest-worker-separate-service.md`](../docs/adr/0016-news-ingest-worker-separate-service.md), [`docs/adr/0023-worker-source-discovery-jobs.md`](../docs/adr/0023-worker-source-discovery-jobs.md), [`docs/design-system.md`](../docs/design-system.md), [`tests/manual/news-inbox.md`](../tests/manual/news-inbox.md)

---

## 1. Thẩm định Tiền kiểm (`cris-how-to-sync` 5W1H & `cris-doctor`)

### 1.1. CRIS TARGET ASSESSMENT: Lưu `News Source` TikTok từ `/share` kèm `crawlSince` & Opt-in Auto-Summary

- **Why (Bài toán gốc & YAGNI):** Khi Owner đang lướt TikTok và chia sẻ một video hay vào `/share`, hiện tại hệ thống chỉ lưu riêng video đó; muốn theo dõi tiếp người đăng thì phải tự thoát sang `/news` → Quản lý nguồn → dán tay URL hồ sơ. Ngoài ra, nguồn `tiktok_profile` hiện tại có 2 khoảng trống thực tế: (1) [lib/news/source-discovery.ts](../lib/news/source-discovery.ts) chưa lọc mốc thời điểm lưu nguồn nên kéo cả video cũ/video ghim; (2) [lib/news/ingest.ts](../lib/news/ingest.ts#L569-L576) ép `skipHeavyMedia = true` cho mọi mục `origin: "cron"`, khiến các video TikTok caption ngắn kẹt ở `partial` (`[AWAITING_ANALYSIS]`) thay vì tự tóm tắt. Tính năng tận dụng ~80% hạ tầng sẵn có (0 bảng mới, 0 dependency mới, 0 migration DB) nên không vi phạm YAGNI.
- **What (Phân loại):** `FEATURE` (mở rộng luồng `Share Target` + `SourceDiscoveryJob` + `NewsSource.configJson`).
- **Where (Domain & Affected Flows):** Domain `private-news` (Next.js App Router, PWA Service Worker `public/sw.js`, và `news-ingest-worker` Python). Luồng bị ảnh hưởng đã xác nhận bằng `yarn intel trace`:
  - `FLOW_NEWS_PWA_SHARE_TARGET`
  - `FLOW_NEWS_RSS_CRON_SYNC`
  - `FLOW_NEWS_INGEST_PIPELINE`
- **Who (Actor & Action Owner):** Actor runtime: chỉ **`Owner`** (giữ nguyên chặn `Visitor` theo ADR-0019/ADR-0022). Bước tiếp theo: **Owner duyệt plan & đề xuất ADR-0032** → triển khai theo các batch ở mục 6.
- **KẾT LUẬN CUỐI CÙNG:** 🟡 **CẢI THIỆN / ĐIỀU CHỈNH (CONDITIONAL)** — Kiến trúc phù hợp, 0 vi phạm bất biến cứng và 0 từ cấm Glossary, nhưng cần:
  1. Owner xác nhận bổ sung **ADR-0032** (nới quy ước "0 token Whisper/Vision" ở phần bối cảnh của ADR-0023 sang chế độ opt-in `autoDeepSummarize` theo từng `News Source`).
  2. Đồng bộ **cả 2 đường `/share`**: `public/sw.js` (Android Quick Share `POST /share/quick`) và `components/news/ShareTargetClient.tsx` (fallback `GET /share`), tránh chỉ sửa React mà bỏ sót luồng chính trên Android.
  3. Tắt `skipHeavyMedia` thay vì bật `forceDeep = true` để giữ nguyên nhánh ưu tiên caption miễn phí cho các kênh có mô tả dài.

### 1.2. Kết quả Tiền kiểm Tự động (`2026-12-13`, `main` @ `7395e56`)

- **`yarn intel how-to-sync`:** 🟢 0 vi phạm bất biến ADR · 🟢 0 từ cấm trong `GLOSSARY.md` · 🔄 Cần đồng bộ `cris-workspace-map.json` + `CRIS_WORKSPACE_MAP.md` trong commit triển khai.
- **`yarn doctor` (toàn repo, bỏ Cris AI):**
  - **0 `bug`, 0 `risk`** toàn bộ 32 check (`BUILD-TSC`, `BUILD-ESLINT`, `PY-MYPY`, `DATA-SCHEMA-SQL`, `INTEL-STATUS`, `BE-ROUTE-AUTH`, `BE-ROUTE-VALIDATION`, `SEC-SECRET`, `FE-*`, `DS-ICON-LIB` đều xanh).
  - Rà soát `.handoff/doctor/DOCTOR-2026-12-12.md` trên toàn bộ file dự kiến chạm tới (`public/sw.js`, `ShareTargetClient.tsx`, `NewsSourceFields.tsx`, `SourcesManagerSheet.tsx`, `lib/news/*`, `app/api/ingest/route.ts`, `discovery.py`): **0 finding tồn đọng**. Finding duy nhất gần vùng này là `PY-RUFF` `nit` ở `news-ingest-worker/news_worker/extractors/pipeline.py:452` (`C901: _gather_hybrid_tasks`), nhưng kế hoạch này **không cần sửa `pipeline.py`** nên giữ nguyên để tránh phình diff.
- **CGent Personal Knowledge Base (`cgent` MCP):** Đã thử gọi `cgent_get_owner_memories` và `cgent_search_knowledge` theo quy ước nhưng remote `https://crisne.blog` trả HTTP `401` (`CGENT_ADMIN_API_KEY` chưa khớp `ADMIN_API_KEY`). Ghi nhận để Owner đồng bộ lại key nếu cần ở phiên kế tiếp.

### 1.3. Ma trận Hiệu ứng Đồng bộ Theo Pha (`WHEN` / `HOW`)

#### Pha A — Pre-code (Chốt trước khi viết code)
- [ ] **Owner duyệt bản plan này** và chốt các điểm mở (nếu có) ở mục 9.
- [ ] **Ghi ADR bổ sung (`ADR-0032`)** trong `docs/adr/` (chỉ ghi sau khi Owner xác nhận; không sửa nội dung ADR-0023 theo `AGENTS.md`). Không cần thêm thuật ngữ mới vào `GLOSSARY.md` (dùng đúng `News Source`, `News Item`, `Owner`; không dùng `channel` hay `subscription` làm tên khái niệm trong spec/code mới).

#### Pha B — In-commit (Đi cùng commit trong repo)
- [ ] **Dual-Service Sync:** Next.js (`lib/news/*`, `app/api/ingest/route.ts`, `logic/news/newsService.ts`, `components/news/*`, `public/sw.js`) + Python worker (`news-ingest-worker/news_worker/extractors/discovery.py`). Không cần thay đổi hợp đồng endpoint `claim`/`complete` (tái sử dụng `items <= 20` và `skipHeavyMedia` đã có sẵn).
- [ ] **Schema & Test Sync:** **Không cần đổi `prisma/schema.prisma` hay `prisma/init-turso.sql`** vì cấu hình `crawlSince` và `autoDeepSummarize` nằm trong `NewsSource.configJson` đã tồn tại.
- [ ] **RAG / Memory Hook Sync:** Không áp dụng (chỉ chạm domain `private-news`, không sửa Topic/Lesson/OwnerMemory).
- [ ] **Observability & Env Docs Sync:** Không thêm biến môi trường mới (`docs/DEPLOY_ENV.md` không đổi).
- [ ] **Code Intelligence Sync:** Cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json` và `docs/code-intel/CRIS_WORKSPACE_MAP.md` cho `FLOW_NEWS_PWA_SHARE_TARGET`, `FLOW_NEWS_RSS_CRON_SYNC`, `FLOW_NEWS_INGEST_PIPELINE`; xác minh `yarn intel status` báo `🟢 OK`.
- [ ] **Manual Test Doc Sync:** Bổ sung case `N27–N29` vào `tests/manual/news-inbox.md`.

#### Pha C — Post-merge (`deploy_steps`)
- [ ] **Thứ tự deploy:** Deploy **Next.js (Vercel) trước → `news-ingest-worker` sau** (xem mục 8).
- [ ] **Database Turso:** Không cần migration.
- [ ] **Môi trường Worker:** Đảm bảo hạ tầng chạy `news-ingest-worker` không bị TikTok chặn IP (dùng IP dân cư hoặc cấu hình sẵn `MEDIA_PROXY_URL`).

### 1.4. Kế hoạch Đồng bộ Code Intelligence (`cris-code-intel` Spec)

```json
{
  "newEntryPoints": [],
  "newExecutionFlows": [],
  "updatedExecutionFlows": [
    {
      "id": "FLOW_NEWS_PWA_SHARE_TARGET",
      "changes": [
        "POST /api/ingest bổ sung trường tuỳ chọn tiktokProfile (handle, profileUrl, existingSourceId, existingSourceEnabled, autoDeepSummarize) khi origin='share' trên URL video/ảnh TikTok",
        "public/sw.js và components/news/ShareTargetClient.tsx hiển thị lựa chọn 'Chỉ video này' hoặc 'Lưu & theo dõi @handle' (gọi POST/PATCH /api/news/sources với crawlSince + autoDeepSummarize=true) và tạm dừng auto-close khi có lựa chọn mới"
      ]
    },
    {
      "id": "FLOW_NEWS_RSS_CRON_SYNC",
      "changes": [
        "news-ingest-worker/news_worker/extractors/discovery.py dò dư buffer +3 video cho tiktok_profile (tránh video ghim) và fallback timestamp bằng TikTok Snowflake ID",
        "lib/news/source-discovery.ts#completeSourceDiscoveryJob lọc bỏ video đăng trước NewsSource.configJson.crawlSince (và fail-closed mục không xác định được ngày đăng) trước khi cắt theo maxItems"
      ]
    },
    {
      "id": "FLOW_NEWS_INGEST_PIPELINE",
      "changes": [
        "lib/news/ingest.ts#claimNextIngestJob đọc NewsSource.configJson.autoDeepSummarize để đặt skipHeavyMedia=false (vẫn giữ forceDeep=false để ưu tiên caption trước Whisper/Vision)"
      ]
    }
  ],
  "updatedDataModels": [
    {
      "model": "NewsSource",
      "field": "configJson",
      "note": "Bổ sung 2 khóa JSON tùy chọn: crawlSince (ISO-8601 UTC) và autoDeepSummarize (boolean, loại trừ nhau với lazySummarize)"
    }
  ]
}
```

---

## 2. Mục tiêu, Ranh giới & Bằng chứng Kiểm chứng Thực tế

### 2.1. Làm (In-Scope)
- Mở rộng giải mã URL TikTok (cả `/@handle/video/<id>`, `/@handle/photo/<id>`, link rút gọn `vt.tiktok.com`, `vm.tiktok.com` và `tiktok.com/t/...`) để nhận diện hồ sơ `@handle`.
- Trên cả hai đường `/share` (`public/sw.js` Quick Share trên Android và `ShareTargetClient.tsx`), khi chia sẻ video/bài ảnh TikTok, cho Owner chọn **Chỉ video này** hoặc **Lưu cả nguồn TikTok `@handle`** để tự crawl video mới về sau.
- Lưu mốc thời gian `crawlSince` khi tạo `News Source` `tiktok_profile`; mọi lần quét sau chỉ nạp video có `publishedAt >= crawlSince` (bỏ qua video cũ và tối đa 3 video ghim).
- Bổ sung tuỳ chọn opt-in `autoDeepSummarize` theo từng `News Source` (bật mặc định khi lưu từ `/share`, tắt mặc định với nguồn khác, cho phép bật/tắt lại trong `SourcesManagerSheet`): ưu tiên tóm tắt từ caption khi đủ dài (`>= 300` ký tự), chỉ rơi sang Whisper/Vision/đọc slide khi caption ngắn.
- Tái sử dụng hoàn toàn lịch cron `1/3/7` ngày + `fetchHour` + nút `Quét ngay` sẵn có; kết quả hiển thị trong `/news` Inbox.

### 2.2. Không làm (Out-of-Scope)
- Không quét bù (`backfill`) video cũ đã đăng trước thời điểm lưu nguồn.
- Không tăng tần suất cron dày hơn chu kỳ `1/3/7` ngày hiện có.
- Không mở rộng luồng chọn lưu nguồn từ `/share` cho nền tảng khác (YouTube, Facebook, Instagram) trong lượt này.
- Không đụng tới Cris AI (`/portfolio`, `components/floating-bot/**`, `hooks/use-floating-chat.ts`) hay `news-ingest-worker/news_worker/extractors/pipeline.py`.

### 2.3. Kiểm chứng thực tế trên kênh mẫu (`@trihuynh.dev2026`, đo ngày `2026-12-13`)
Chạy trực tiếp `discovery._extract_tiktok_profile_sync("https://www.tiktok.com/@trihuynh.dev2026", 8, settings)` không cần proxy:
- **1.58 giây**, trả đủ **8/8 video**, 0 lỗi chặn IP/captcha.
- **8/8 video có `raw_timestamp` chính xác tới giây** và khớp Snowflake ID (`video_id >> 32`, lệch 4–17s lúc upload → publish).
- **8/8 video có caption 924–1.480 ký tự** (`is_substantive_description = True`, vượt ngưỡng `300`), cho thấy nếu giữ `forceDeep = false` và chỉ tắt `skipHeavyMedia`, kênh kiểu này tốn **0 token Whisper/Vision** mà vẫn auto-summary đầy đủ.

---

## 3. Thiết kế Kỹ thuật End-to-End

```mermaid
flowchart LR
  A["Owner Share video TikTok<br/>(Android /share/quick hoặc /share)"] --> B["POST /api/ingest<br/>(origin='share')"]
  B --> C["resolveAndValidateUrl<br/>(vt/vm/tiktok.com/t -> canonical)"]
  C --> D["Enqueue NewsItem (video)<br/>+ lookup NewsSource(@handle)"]
  D --> E{"Owner chọn trên /share"}
  E -- "Chỉ video này / Vuốt Back" --> F["Đóng ngay<br/>(Video đã ở /news)"]
  E -- "Cả nguồn @handle" --> G["POST /api/news/sources<br/>(crawlSince=now, autoDeepSummarize=true)"]
  G --> H["Cron 1/3/7 ngày hoặc Quét ngay<br/>-> SourceDiscoveryJob"]
  H --> I["Worker discovery.py<br/>(yt-dlp cap+3, Snowflake fallback)"]
  I --> J["Next.js completeSourceDiscoveryJob<br/>(lọc publishedAt >= crawlSince -> cắt maxItems)"]
  J --> K["Enqueue IngestJob<br/>(forceDeep=false)"]
  K --> L["claimNextIngestJob<br/>(skipHeavyMedia=false nếu autoDeepSummarize)"]
  L --> M["Worker pipeline.py<br/>(Caption >= 300 -> LLM; ngắn -> Whisper/Vision)"]
  M --> N["/news Inbox<br/>(tldr + takeaways đầy đủ)"]
```

### 3.1. Cấu hình dữ liệu (`NewsSource.configJson` — 0 migration DB)

Tái sử dụng cột `NewsSource.configJson` (mặc định `"{}"`) trong `prisma/schema.prisma`, không thêm cột hay bảng mới:

```ts
interface NewsSourceConfigPayload {
  maxItemsPerScan?: number;     // 1..10, mặc định 5
  lazySummarize?: boolean;      // mặc định false
  autoDeepSummarize?: boolean;  // MỚI: mặc định false; opt-in tự chạy Whisper/Vision khi caption ngắn
  crawlSince?: string | null;   // MỚI: ISO-8601 UTC; chỉ crawl bài có publishedAt >= mốc này
}
```

- **Quy ước loại trừ (`lazySummarize` vs `autoDeepSummarize`):**
  - Nếu `autoDeepSummarize === true`, ép `lazySummarize = false` (và ngược lại khi bật `lazySummarize`, ép `autoDeepSummarize = false`), áp dụng nhất quán ở cả `mergeSourceConfigJson` ([lib/news/sources.ts](../lib/news/sources.ts#L161-L179)) lẫn UI `NewsSourceFields.tsx`.
- **Giá trị mặc định `crawlSince`:**
  - Trong [lib/news/sources.ts](../lib/news/sources.ts#L98-L149) (`createNewsSource`): khi `sourceType === "tiktok_profile"`, nếu `input.crawlSince` là chuỗi ISO hợp lệ thì lưu giá trị đó; nếu `input.crawlSince === undefined` thì tự gán `new Date().toISOString()`; chỉ để trống khi truyền tường minh `crawlSince: null`. Nguồn `tiktok_profile` cũ đã tồn tại trước bản này không có khóa `crawlSince` nên không bị đổi hành vi đột ngột.
- **Schema & DTO (`lib/news/schemas.ts`):**
  - Thêm `autoDeepSummarize: z.boolean().optional()` và `crawlSince: OptionalDateStringSchema` vào `CreateNewsSourceSchema` & `UpdateNewsSourceSchema`.
  - Thêm helper `parseNewsSourceAutoDeepSummarize(configJson): boolean` và `parseNewsSourceCrawlSince(configJson): string | null`.
  - Bổ sung `autoDeepSummarize?: boolean` và `crawlSince?: string | null` vào `NewsSourceDto` và `serializeNewsSource`.

### 3.2. Trích xuất hồ sơ TikTok & Resolve link rút gọn

1. **Mở rộng redirect cho `tiktok.com/t/...` ([lib/news/url-guard.ts](../lib/news/url-guard.ts#L455-L460)):**
   - Hiện `SHORT_LINK_DOMAINS` đã có `vt.tiktok.com` và `vm.tiktok.com`, nhưng link rút gọn dạng `https://www.tiktok.com/t/ZT.../` chạy trên domain chính nên chưa đi qua `followRedirectsSafely`.
   - Mở rộng `requiresShareRedirectResolution(parsed)` trả `true` thêm cho host `tiktok.com` / `m.tiktok.com` khi `pathname.startsWith("/t/")`. Toàn bộ bước redirect vẫn đi qua `validateRedirectTarget` và `assertPublicHostname` (SSRF guard).
2. **Helper parse hồ sơ & Snowflake ID ([lib/news/platform-feeds.ts](../lib/news/platform-feeds.ts#L216-L242)):**
   - Giữ nguyên `parseTikTokProfileUrl(rawUrl)` cho hồ sơ gốc `/@handle`.
   - Thêm `extractTikTokProfileFromUrl(rawUrl)`: nhận `/@handle`, `/@handle/video/<id>`, `/@handle/photo/<id>` trên `tiktok.com` / `m.tiktok.com` (bỏ qua `@_`) → trả `{ handle, profileUrl, itemId, isProfileRoot }`.
   - Thêm `extractTikTokSnowflakePublishedAtMs(rawUrlOrId)`: tách chuỗi số `18–20` chữ số ở cuối `/video/<id>`, `/photo/<id>` hoặc `/v/<id>.html`, tính `Number(BigInt(id) >> 32n) * 1000`, chỉ chấp nhận trong khoảng hợp lệ (`2016-01-01` .. `2050-01-01`).
3. **Làm giàu phản hồi `POST /api/ingest` khi `origin === "share"` ([lib/news/ingest.ts](../lib/news/ingest.ts), [app/api/ingest/route.ts](../app/api/ingest/route.ts)):**
   - Khi `input.origin === "share"` và `validated.platform === "tiktok"`:
     - Gọi `extractTikTokProfileFromUrl(validated.canonicalUrl)`.
     - Nếu `null` (trường hợp hiếm link chuyển về `/v/<id>.html` không kèm `@handle`), gọi fallback nhẹ `https://www.tiktok.com/oembed?url=...` với `AbortSignal.timeout(2500)` (chỉ đọc `author_url`, rồi validate lại bằng `parseTikTokProfileUrl`, nuốt lỗi nếu timeout để không làm chậm/hỏng việc lưu video).
     - Nếu có `profileUrl` và không phải `isProfileRoot`: tra `prisma.newsSource.findUnique({ where: { feedUrl: profileUrl }, select: { id: true, name: true, enabled: true, configJson: true } })` (1 truy vấn index duy nhất) và gắn vào kết quả trả về:
       ```ts
       export interface ShareTikTokProfileDto {
         handle: string;                 // "@trihuynh.dev2026"
         profileUrl: string;             // "https://www.tiktok.com/@trihuynh.dev2026"
         existingSourceId: string | null;
         existingSourceName: string | null;
         existingSourceEnabled: boolean;
         existingAutoDeepSummarize: boolean;
       }
       ```
     - Cả trạng thái `queued` và `duplicate` đều trả `tiktokProfile` (vì Owner có thể chia sẻ lại 1 video đã lưu để bấm theo dõi nguồn của nó).

### 3.3. Trải nghiệm `/share` đồng bộ trên CẢ `public/sw.js` và `ShareTargetClient.tsx`

> **Điểm quan trọng từ trace `FLOW_NEWS_PWA_SHARE_TARGET`:** Trên Android PWA cài đặt thật, `POST /share/quick` bị `public/sw.js` chặn trước khi chạm tới Next.js, còn `ShareTargetClient.tsx` phục vụ `GET /share?url=...` (fallback khi SW chưa kiểm soát hoặc quay lại sau `/login`). Cả hai phải có hành vi giống hệt nhau.

#### Hành vi UX theo trạng thái sau khi `/api/ingest` trả về
- **Video đã được lưu ngay trong nền (`event.waitUntil`)** trước khi Owner bấm chọn — đảm bảo case thủ công **N23** (vuốt Back sớm vẫn không mất video) tiếp tục giữ nguyên 100%.
- **Phân nhánh hiển thị trong glass dock:**
  1. **Không phải TikTok, hoặc offline (`queued`), hoặc không tìm được `tiktokProfile`:** Giữ nguyên hành vi hiện tại (tự đóng sau `700ms` / `1400ms`).
  2. **TikTok + nguồn đã tồn tại & đang bật & đã bật `autoDeepSummarize`:** Hiện dòng trạng thái gọn `"Đang tự động theo dõi @handle"` trong dock; vẫn tự đóng bình thường sau `900ms` (không bắt bấm thêm).
  3. **TikTok + nguồn chưa tồn tại (hoặc đã có nhưng đang tắt / chưa bật `autoDeepSummarize`):**
     - **Dừng auto-close** (thanh hairline dừng ở trạng thái chờ chọn, không tự tắt mất trước khi Owner kịp đọc).
     - Hiển thị hàng lựa chọn 2 nút rõ ràng (cao `44px`, chạm 1 tay thoải mái, tuân thủ token `docs/design-system.md`):
       - **`Chỉ video này`** *(nút phụ/mặc định thoát nhanh)*: gọi ngay `tryClose()` (hoặc hiện gợi ý vuốt Back nếu trình duyệt chặn `window.close()`), không tạo `News Source`.
       - **`+ Cả kênh @handle`** *(nút chính — hoặc `Bật tự tóm tắt @handle` nếu nguồn đã tồn tại nhưng đang tắt/chưa bật)*:
         - Gọi `POST /api/news/sources` (hoặc `PATCH /api/news/sources/[id]`) với payload:
           ```json
           {
             "name": "TikTok @trihuynh.dev2026",
             "feedUrl": "https://www.tiktok.com/@trihuynh.dev2026",
             "domain": "tiktok.com",
             "sourceType": "tiktok_profile",
             "maxItemsPerScan": 5,
             "fetchIntervalDays": 1,
             "fetchHour": 7,
             "autoDeepSummarize": true,
             "lazySummarize": false
           }
           ```
           *(Server tự gắn `crawlSince = now.toISOString()` tại thời điểm lưu để tránh lệch đồng hồ thiết bị).*
         - Nếu gặp `409 Conflict` (bấm nhanh 2 lần hoặc đã tạo từ tab khác): coi như đã theo dõi thành công (idempotent UX).
         - Khi lưu nguồn xong: đổi tiêu đề/chi tiết sang `"Đã lưu & theo dõi @handle"` / `"Từ bây giờ video mới sẽ tự tóm tắt về News"` → rung nhẹ haptic + tự đóng sau `900ms`.
     - Trên `ShareTargetClient.tsx`: giữ nguyên nút `+ Ghi chú / Tag` và `Mở ngay`; vẫn dùng helper từ `logic/news/newsService.ts` (`createNewsSource`, `updateNewsSource`) thay vì gọi `fetch` trực tiếp trong component.

#### Bổ sung giao diện quản lý nguồn (`NewsSourceFields.tsx` & `SourcesManagerSheet.tsx`)
- Trong [components/news/NewsSourceFields.tsx](../components/news/NewsSourceFields.tsx#L486-L566) (`SourceTier2OptionFields`): khi `isTikTokProfile === true`, thêm:
  - Switch **`Tự động tóm tắt đầy đủ`** (mô tả: *"Ưu tiên caption nếu đủ dài; tự chạy Whisper/Vision khi video thiếu caption, giới hạn theo trần số bài mỗi lần quét."*), tự tắt `lazySummarize` khi bật và ngược lại.
  - Dòng hiển thị read-only mốc lọc nếu `crawlSince` có giá trị: `"Chỉ crawl video đăng từ <formatDateTime(crawlSince)>"` (dùng hàm `formatDateTime` sẵn có của repo).
- Cập nhật câu warning preview trong [lib/news/feed-discovery.ts](../lib/news/feed-discovery.ts#L957-L959) cho khớp với cả 2 chế độ nhẹ và opt-in tự tóm tắt đầy đủ.

### 3.4. Lọc mốc thời gian & Video ghim (Discovery + Worker)

1. **Worker Python ([news-ingest-worker/news_worker/extractors/discovery.py](../news-ingest-worker/news_worker/extractors/discovery.py)):**
   - Giữ đúng ranh giới ADR-0023: worker **không** lọc nghiệp vụ hay đọc DB, chỉ lấy đủ siêu dữ liệu thô đáng tin cậy.
   - **Buffer video ghim:** thêm hằng `_TIKTOK_PINNED_BUFFER = 3` và `_TIKTOK_DISCOVERY_HARD_CAP = 15`. Trong `discover_tiktok_profile(profile_url, max_items, settings)`, nâng `fetch_cap = min(max(1, max_items) + _TIKTOK_PINNED_BUFFER, _TIKTOK_DISCOVERY_HARD_CAP)` cho cả `_extract_tiktok_profile_sync` lẫn slice trả về (nằm gọn trong trần `max_length=20` sẵn có của `DiscoveryCompleteReadyPayload` và `SourceDiscoveryCompleteSchema`).
   - **Fallback Snowflake timestamp:** thêm `_extract_tiktok_snowflake_published_at(video_id: str) -> str | None`; trong `discover_tiktok_profile`, gán:
     ```python
     published_at = _format_entry_published_at(entry) or _extract_tiktok_snowflake_published_at(item_id)
     ```
2. **Next.js ([lib/news/source-discovery.ts](../lib/news/source-discovery.ts#L223-L345)):**
   - Trong `completeSourceDiscoveryJob`:
     - Đọc `crawlSinceIso = parseNewsSourceCrawlSince(job.source.configJson)` và `crawlSinceMs = crawlSinceIso ? Date.parse(crawlSinceIso) : null`.
     - Tạo hàm thuần `filterDiscoveredItemsByCutoff(items, { crawlSinceMs, maxItems, sourceType })`:
       1. Với mỗi item, xác định `effectivePublishedMs = parseOptionalMs(item.publishedAt) ?? (sourceType === "tiktok_profile" ? extractTikTokSnowflakePublishedAtMs(item.url) : null)`.
       2. Nếu `crawlSinceMs !== null`:
          - Mục không xác định được `effectivePublishedMs` → **bỏ qua (`skippedStale++`)** *(fail-closed để không bao giờ lọt video cũ không ngày)*.
          - Mục có `effectivePublishedMs < crawlSinceMs` → **bỏ qua (`skippedStale++`)** *(loại sạch video cũ và video ghim)*.
       3. Sắp xếp các mục đạt chuẩn theo `effectivePublishedMs` mới nhất trước, rồi cắt theo `job.maxItems` (phần vượt trần tính vào `skippedOverCap++`).
       4. Nếu `publishedAt` gốc rỗng nhưng Snowflake suy ra được, điền ISO string đã chuẩn hoá vào `item.publishedAt` trước khi truyền cho `enqueueNewsUrl`.
     - Gọi `enqueueDiscoveredItems` trên danh sách đã lọc & cắt; giữ nguyên dedupe (`canonicalUrl`, `NewsDismissedTombstone`), ghi `NewsSourceScan` và trả thêm `skippedStale` / `skippedOverCap` (khi `> 0`) trong `CronSyncSourceResult` (giống quy ước `PLAN-news-freshness.md`, không cần thêm cột DB).

### 3.5. Auto-summary thông minh (Caption-first → Whisper/Vision fallback)

- Trong [lib/news/ingest.ts](../lib/news/ingest.ts#L569-L664):
  - Trong `claimNextIngestJob`: mở rộng query `include` trên `candidate`:
    ```ts
    include: {
      newsItem: {
        include: {
          source: { select: { configJson: true } },
        },
      },
    }
    ```
  - Cập nhật `shouldSkipHeavyMediaForClaim`:
    ```ts
    function shouldSkipHeavyMediaForClaim(
      origin: string,
      forceDeep: boolean,
      parsedPass: AnalysisPassType | null,
      allowHeavyMediaOnCron = false
    ): boolean {
      if (origin !== "cron" || forceDeep || allowHeavyMediaOnCron) return false;
      return !parsedPass || parsedPass === "default";
    }
    ```
  - Tính `allowHeavyMediaOnCron = parseNewsSourceAutoDeepSummarize(candidate.newsItem.source?.configJson)` và truyền vào `shouldSkipHeavyMediaForClaim`.
- **Hiệu quả trên `pipeline.py` (0 dòng sửa ở `pipeline.py`):**
  - Vì `forceDeep` vẫn là `false`, [pipeline.py](../news-ingest-worker/news_worker/extractors/pipeline.py#L640-L653) chạy đúng thứ tự:
    1. Nếu caption dài (`>= 300` ký tự, ví dụ `@trihuynh.dev2026`): trả về ngay `extractionMethod = "description"` → LLM tóm tắt, **0 token Whisper/Vision**.
    2. Nếu caption ngắn/trống:
       - Nguồn không bật `autoDeepSummarize`: `skipHeavyMedia = true` → dừng `partial` (`[AWAITING_ANALYSIS]`), đúng như cũ.
       - Nguồn có bật `autoDeepSummarize`: `skipHeavyMedia = false` → tự động đi tiếp vào `_extract_tiktok_photo_post` (nếu là bài ảnh `/photo/` hoặc slideshow) hoặc `_extract_video_tiers` (captions → Groq Whisper → Gemini Vision) → trả kết quả `ready` kèm `tldr` + `takeaways` vào `/news` Inbox.

---

## 4. Ma trận Xử lý Tình huống Biên (Edge Cases)

| # | Tình huống biên | Cách xử lý trong thiết kế |
|---|---|---|
| 1 | **Short link mobile** (`vt.tiktok.com/...`, `vm.tiktok.com/...`, `tiktok.com/t/...`) chưa chứa `@handle` | `resolveAndValidateUrl` (có SSRF guard) theo redirect ra canonical URL `/@handle/video/<id>` ngay trong `POST /api/ingest` và trả kèm `tiktokProfile`; UI chỉ hiển thị lựa chọn sau khi nhận response (đã kịp resolve trong 1 round-trip). |
| 2 | **URL TikTok không chứa `@handle` ngay cả sau redirect** (ví dụ `/v/<id>.html`) | Fallback gọi `https://www.tiktok.com/oembed?url=...` timeout `2.5s` lấy `author_url`; nếu vẫn không có hoặc timeout, bỏ qua `tiktokProfile` và giữ luồng lưu video đơn bình thường (không làm lỗi share). |
| 3 | **Hồ sơ TikTok đã lưu từ trước** | Lookup `NewsSource.feedUrl` trong `/api/ingest`: nếu đã bật & đã có `autoDeepSummarize` → hiện nhãn `"Đang theo dõi @handle"` và auto-close; nếu đang tắt/chưa bật → hiện nút bật lại qua `PATCH`; nếu có race `409 Conflict` lúc bấm → xử lý thành công idempotent. |
| 4 | **Video ghim (pinned) cũ nằm đầu hồ sơ** (tối đa 3 video) | Worker dò dư `min(maxItems + 3, 15)` mục; Next.js lọc bỏ toàn bộ mục `publishedAt < crawlSince` rồi mới cắt về `maxItems`, đảm bảo vẫn nhận đủ tối đa `maxItems` video mới. |
| 5 | **Entry từ `yt-dlp` thiếu `timestamp` / `upload_date`** | Fallback giải mã 32 bit cao của TikTok Snowflake ID (`video_id >> 32`) ở cả worker lẫn Next.js; nếu vẫn không có ngày đăng và nguồn có `crawlSince` thì bỏ qua (fail-closed) thay vì kéo nhầm video cũ. |
| 6 | **Bài ảnh / slide TikTok (`/photo/<id>`)** | `extractTikTokProfileFromUrl` hỗ trợ cả `/@handle/photo/<id>`; khi `autoDeepSummarize = true` (`skipHeavyMedia = false`), `pipeline.py` đã có nhánh `_extract_tiktok_photo_post` đọc chữ trên ảnh khi caption ngắn. |
| 7 | **Mất mạng khi share trên Android (`public/sw.js`)** | `sendToInbox` trả `offline` → link vào hàng đợi IndexedDB + Background Sync như cũ; không hiện lựa chọn lưu nguồn khi offline để tránh trạng thái giả. |
| 8 | **Owner vuốt Back sớm trên Android (case N23)** | Video đã được `POST /api/ingest` trong `event.waitUntil` trước khi hiện nút chọn, nên vuốt Back sớm vẫn lưu an toàn video đó và không tự ý tạo nguồn ngoài ý muốn. |
| 9 | **Xung đột `lazySummarize` và `autoDeepSummarize`** | Hai cờ loại trừ lẫn nhau ở cả UI (`NewsSourceFields`) lẫn backend (`sources.ts`), tránh tình trạng nguồn bật tự tóm tắt nhưng bị Lazy Ingest chặn không tạo `IngestJob`. |

---

## 5. Đề xuất ADR Bổ sung (Pre-code — Chờ Owner duyệt)

Theo `AGENTS.md` (*"ADR đã chốt thì không sửa nội dung: viết ADR mới..."* và *"Chỉ ghi `docs/adr/` khi user yêu cầu"*), đề xuất soạn mới file **`docs/adr/0032-tiktok-source-crawl-since-and-opt-in-auto-summary.md`** sau khi Owner phê duyệt:

- **Nội dung quyết định:**
  1. Giữ nguyên toàn bộ ranh giới của ADR-0016 và ADR-0023: bước `SourceDiscoveryJob` trên `news-ingest-worker` vẫn chỉ trích xuất siêu dữ liệu thô, không đọc DB và không chạy media nặng.
  2. Cho phép `NewsSource` kiểu discovery lưu mốc `crawlSince` và cờ opt-in `autoDeepSummarize` trong `NewsSource.configJson` (không thêm bảng/cột mới).
  3. Khi `autoDeepSummarize = true`, `claimNextIngestJob` ở Next.js đặt `skipHeavyMedia = false` nhưng giữ `forceDeep = false` — ưu tiên dùng caption nếu đủ dài (`>= 300` ký tự) và chỉ chạy Whisper/Vision khi thiếu caption, khống chế chi phí qua trần `maxItemsPerScan` (mặc định `5`, tối đa `10`).

---

## 6. Kế hoạch Triển khai theo Batch (Sau khi Owner duyệt)

| Batch | Phạm vi | File dự kiến tạo / sửa | Trạng thái |
| :--- | :--- | :--- | :--- |
| **Batch 0** *(Pre-code)* | Chốt ADR bổ sung | `docs/adr/0032-tiktok-source-crawl-since-and-opt-in-auto-summary.md`, `docs/README.md` | `DONE` |
| **Batch 1** *(Core Next.js — Data, URL, Discovery & Claim)* | `configJson` (`crawlSince`, `autoDeepSummarize`), resolve `/t/...`, tách `@handle` + Snowflake ID, lọc `crawlSince` trước cắt cap, `claimNextIngestJob` đọc `autoDeepSummarize` | `lib/news/schemas.ts`, `lib/news/url-guard.ts`, `lib/news/platform-feeds.ts`, `lib/news/sources.ts`, `lib/news/source-discovery.ts`, `lib/news/ingest.ts`, `lib/news/feed-discovery.ts` | `DONE` |
| **Batch 2** *(Python Worker — Pinned buffer & Snowflake fallback)* | Buffer `+3` cho `discover_tiktok_profile`, fallback Snowflake timestamp | `news-ingest-worker/news_worker/extractors/discovery.py` | `DONE` |
| **Batch 3** *(Share Target UI & Quản lý Nguồn)* | Đồng bộ lựa chọn `Chỉ video này` / `+ Cả kênh @handle` ở cả `public/sw.js` và `ShareTargetClient.tsx`; cập nhật `logic/news/newsService.ts`, `NewsSourceFields.tsx`, `SourcesManagerSheet.tsx` | `public/sw.js`, `components/news/ShareTargetClient.tsx`, `logic/news/newsService.ts`, `components/news/NewsSourceFields.tsx`, `components/news/SourcesManagerSheet.tsx` | `DONE` |
| **Batch 4** *(Test, Docs & Code Intel Sync)* | Unit/route test Next.js, pytest worker, cập nhật `tests/manual/news-inbox.md`, đồng bộ `cris-code-intel` | `tests/unit/news-url-guard.test.ts`, `tests/unit/news-platform-and-json-feed.test.ts`, `tests/unit/news-schemas.test.ts`, `tests/route/news-ingest-route.test.ts`, `tests/route/news-source-discovery-route.test.ts`, `tests/unit/news-share-target.test.tsx`, `tests/unit/pwa-share-sw.test.ts`, `news-ingest-worker/tests/test_multi_source_discovery.py`, `tests/manual/news-inbox.md`, `.agents/skills/cris-code-intel/data/cris-workspace-map.json`, `docs/code-intel/CRIS_WORKSPACE_MAP.md`, `.agents/skills/cris-how-to-sync/references/ARCHITECTURAL_INVARIANTS.md` | `DONE` |

---

## 7. Kế hoạch Kiểm thử & Verification Gate

### 7.1. Kiểm thử tự động (Unit, Route & Pytest)
- **URL & Parser (`tests/unit/news-url-guard.test.ts`, `tests/unit/news-platform-and-json-feed.test.ts`):**
  - Resolve `https://www.tiktok.com/t/...`, `vt.tiktok.com/...`, `vm.tiktok.com/...` qua redirect guard; chặn redirect trỏ IP nội bộ.
  - `extractTikTokProfileFromUrl` với `/@handle/video/<id>`, `/@handle/photo/<id>`, `?lang=vi-VN`, `@_` (reject).
  - `extractTikTokSnowflakePublishedAtMs` khớp timestamp thực tế (vd `7718460272641379604` → `2026-12-12T16:47:53Z`).
- **Config & Sources (`tests/unit/news-schemas.test.ts`, `tests/route/news-sources-cron-route.test.ts`):**
  - Tạo `tiktok_profile` tự gán `crawlSince`, bật `autoDeepSummarize` tự tắt `lazySummarize` (và ngược lại), giữ tương thích ngược với nguồn cũ không có 2 khóa này.
- **Discovery Cutoff & Claim (`tests/route/news-source-discovery-route.test.ts`, `tests/route/news-ingest-route.test.ts`):**
  - `completeSourceDiscoveryJob` nhận 8 mục (gồm 3 video ghim cũ + 1 mục thiếu `publishedAt` không có ID hợp lệ + 4 video mới) → bỏ 3 video ghim & 1 mục thiếu ngày (`skippedStale = 4`), xếp hàng đúng 4 video mới, không đụng tombstone/duplicate.
  - `claimNextIngestJob` trả `skipHeavyMedia: false, forceDeep: false` cho bài từ nguồn có `autoDeepSummarize: true`, và vẫn trả `skipHeavyMedia: true` cho nguồn `tiktok_profile` mặc định (`autoDeepSummarize: false`).
  - `POST /api/ingest` (`origin: "share"`) trả `tiktokProfile` kèm trạng thái `existingSourceId` (và fallback oEmbed khi path thiếu `@handle`).
- **Share UI & Service Worker (`tests/unit/news-share-target.test.tsx`, `tests/unit/pwa-share-sw.test.ts`):**
  - Không phải TikTok → giữ auto-close `700ms`.
  - TikTok kênh mới → dừng auto-close, hiện 2 lựa chọn; bấm `Chỉ video này` đóng ngay không gọi `/api/news/sources`; bấm `+ Cả kênh @handle` gọi `POST /api/news/sources` (`autoDeepSummarize: true`) rồi chuyển trạng thái đã theo dõi; gặp `409` xử lý êm.
  - TikTok kênh đã theo dõi → không hiện nút tạo mới, auto-close bình thường.
  - Offline (`public/sw.js`) → giữ nguyên hàng đợi IndexedDB, không hiện picker.
- **Worker Python (`news-ingest-worker/tests/test_multi_source_discovery.py`):**
  - `discover_tiktok_profile` gọi `yt-dlp` với `playlistend = min(max_items + 3, 15)` và fallback `publishedAt` bằng Snowflake ID khi `timestamp`/`upload_date` cùng là `None`.

### 7.2. Kịch bản Test Thủ công bổ sung (`tests/manual/news-inbox.md`)
- **N27:** Chia sẻ video TikTok từ kênh chưa theo dõi (cả link chuẩn lẫn `vt.tiktok.com`) vào `/share` → chọn `Chỉ video này` → video có trong `/news`, không tạo thêm `News Source`.
- **N28:** Chia sẻ video TikTok từ kênh chưa theo dõi (ví dụ `@trihuynh.dev2026`) → chọn `+ Cả kênh @handle` → nguồn `tiktok_profile` xuất hiện trong Quản lý nguồn với `autoDeepSummarize = Đang bật` và mốc `crawlSince`; bấm `Quét ngay` khi chưa có video mới → 0 video cũ/video ghim bị kéo vào Inbox.
- **N29:** Chia sẻ lại một video từ kênh đã theo dõi → màn `/share` báo `"Đang theo dõi @handle"` và tự đóng; khi kênh đăng video mới sau mốc `crawlSince` và cron/`Quét ngay` chạy → video mới xuất hiện trong `/news` Inbox kèm `tldr`/`takeaways` đầy đủ (kênh caption dài dùng `description`, kênh caption ngắn tự chạy Whisper/Vision).

### 7.3. Verification Gate bắt buộc trước commit (`verify-ci`)
- `yarn tsc --noEmit -p .`
- `yarn lint`
- `yarn test`
- `yarn intel status`
- `yarn doctor --since HEAD --check`
- `cd news-ingest-worker && .venv/bin/python -m pytest -q`

---

## 8. Thứ tự Deploy & Ghi chú Vận hành (`deploy_steps`)

1. **Không cần migration database Turso** (dùng `NewsSource.configJson`) và **không cần thêm biến ENV mới**.
2. **Deploy Next.js (Vercel) trước:**
   - Kích hoạt `/share` + `public/sw.js` mới, `crawlSince` filter + Snowflake fallback trong `completeSourceDiscoveryJob`, và `skipHeavyMedia: false` trong `claimNextIngestJob`.
   - Worker cũ vẫn hoạt động bình thường với Next.js mới (chỉ chưa gửi buffer `+3` cho video ghim).
3. **Deploy `news-ingest-worker` sau:**
   - Kích hoạt buffer `+3` cho video ghim và Snowflake fallback ngay tại tầng discovery.
4. **Hạ tầng TikTok trên production:** Nếu `news-ingest-worker` production chạy trên IP datacenter bị TikTok chặn khi quét hồ sơ, cấu hình biến `MEDIA_PROXY_URL` đã có sẵn trong `docs/DEPLOY_ENV.md`.

---

## 9. Điểm Owner đã duyệt (`2026-12-13`, `/goal`)

1. **ADR-0032:** Đã tạo `docs/adr/0032-tiktok-source-crawl-since-and-opt-in-auto-summary.md` và cập nhật `docs/README.md`, `CRIS_WORKSPACE_MAP.md`, `ARCHITECTURAL_INVARIANTS.md`.
2. **Mặc định `crawlSince`:** Tự gán thời điểm lưu cho mọi `tiktok_profile` tạo mới; nguồn cũ giữ nguyên.
3. **Thông số mặc định từ `/share`:** `5` video/lần quét, chu kỳ `Hằng ngày (07:00 VN)`, `autoDeepSummarize: true`, `lazySummarize: false`.

---

## 10. Kết quả Verify (`2026-12-13`, Node `v22.22.2`, `main` @ `7395e56`)

- `yarn tsc --noEmit -p .`: **PASSED** (0 errors).
- `yarn eslint <19 file đổi thuộc plan>`: **PASSED** (0 errors, 0 warnings).
- `yarn vitest run` (9 file News/Share/Source/SW): **PASSED** (90/90 tests).
- `yarn test` (toàn repo trên Node 22): **188/189 files passed** — 1 fail ngoài phạm vi ở `tests/unit/news-mobile-swipe-drawer.test.tsx:898` thuộc bộ thay đổi chưa commit sẵn (`hooks/use-pull-up-next.ts`, `NewsFeedClient.tsx`, `NewsReaderPanel.tsx`) có từ trước phiên.
- `cd news-ingest-worker && .venv/bin/python -m pytest -q`: **PASSED** (93/93 tests).
- Live smoke `discover_tiktok_profile("https://www.tiktok.com/@trihuynh.dev2026", 5, settings)`: **PASSED** (`live_smoke_count=8`, đúng buffer `5 + 3`, bài mới nhất `2026-12-12T16:47:57Z`).
- `yarn agents:sync --check` & `yarn intel status`: **PASSED** (`🟢 OK: 430 ref map + 101 ref docs đều khớp code`).
- `yarn doctor --since HEAD --check`: **0 bug, 0 risk, 0 lỗi PY-RUFF/PY-MYPY/DS-*** trên toàn bộ các file thuộc plan (2 `BUILD-ESLINT` risk và 1 `nit` còn lại thuộc 3 file chưa commit sẵn từ trước phiên).

