# PLAN: News cron chỉ lấy bài còn mới (freshness window + trần)

- **Trạng thái:** `IN_PROGRESS`
- **Ngày lập:** 2026-12-02 · **Cập nhật:** 2026-12-02
- **Mốc codebase đối chiếu:** `main` @ `f35da06`
- **Phạm vi liên quan:** `knowledge-acquisition` (`FLOW_NEWS_RSS_CRON_SYNC`)
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`.handoff/BACKLOG.md`](./BACKLOG.md), [`.handoff/PLAN-news-weekly-process.md`](./PLAN-news-weekly-process.md), [`.handoff/RESEARCH-external-rss-config.md`](./RESEARCH-external-rss-config.md)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Cron RSS chỉ đưa vào `Chờ xử lý` những News Item còn mới, để bài cũ không lẫn vào inbox; bài cũ chỉ vào khi Owner chủ động quét lùi một nguồn.

**Nguyên nhân (đã trace, `main` @ `f35da06`):**
1. `resolveSyncFeedEntries` chỉ `slice(0, maxItems)` 10 entry mới nhất của feed, không xét tuổi bài: nguồn mới kéo ngay 10 bài có thể cũ cả năm.
2. Tombstone của bài đã bỏ qua hết hạn sau 14 + 90 ngày; feed ít cập nhật (GitHub releases, blog hằng tháng) còn giữ URL trong top 10 nên bài cũ quay lại inbox.
3. Feed `/news` sắp theo `createdAt` nhưng card hiện `publishedAt`, nên bài cũ vừa crawl nằm đầu inbox với nhãn "3 tháng trước".

**Làm (In-Scope):**
- Lọc entry theo cửa sổ thời gian trước khi enqueue, rồi mới cắt theo trần (thay cho "lấy top 10").
- `backfillDays` cho lần quét thủ công một nguồn (bỏ qua cửa sổ, vẫn chịu trần).
- Bộ đếm `skippedStale`, `skippedOverCap` trong response JSON của `/api/news/cron`.
- Script dry-run liệt kê (và `--apply` mới bỏ qua) bài cron cũ đang nằm trong inbox.

**Không làm (Out-of-Scope):**
- Không đổi thứ tự feed (`createdAt`): sau khi có cửa sổ, bài cron có `createdAt ≈ publishedAt`; bài share/manual giữ thứ tự lúc Owner lưu.
- Không tự bỏ qua bài trùng giữa các nguồn (`possibleDuplicateOfId`, ngưỡng 0.72 dễ chặn nhầm); chờ số liệu sau khi có cửa sổ.
- Không thêm cột vào `NewsSourceScan` (bộ đếm chỉ trả JSON), không hiện bộ đếm trên UI.
- Không sửa logic tombstone: bài đã purge cũ hơn cửa sổ nên không quay lại.
- Không chạm `news-ingest-worker` (ADR-0016).

---

## 2. Thiết kế

```
cutoff =
  backfillDays (chỉ khi có sourceId)  → now − backfillDays
  lastFetchedAt                       → max(lastFetchedAt − 48h, now − 14 ngày)
  nguồn chưa từng quét                → now − 7 ngày

entries (đã lọc prerelease GitHub)
  → có publishedAt:   giữ nếu publishedAt ≥ cutoff, ngược lại skippedStale++
  → không publishedAt: giữ, tối đa min(10, trần)
  → cắt theo trần (mặc định 30, env NEWS_CRON_MAX_ITEMS_PER_SOURCE, 1..30), phần dư skippedOverCap++
```

- `lastFetchedAt` không đổi khi nguồn lỗi, nên lần quét thành công kế tiếp tự lấy bù (tối đa 14 ngày).
- Entry đã sắp mới nhất trước, entry không có ngày nằm cuối (`sortEntriesNewestFirst`), nên phần bị cắt là phần cũ nhất.
- Bài bị cắt vì vượt trần sẽ không được lấy bù ở lần sau (cutoff đã qua); chấp nhận, nhìn `skippedOverCap` để quyết bỏ/lọc nguồn.

---

## 3. Tiến độ (`Living Progress`)

| Hạng mục | File | Trạng thái |
| :--- | :--- | :--- |
| Lọc freshness + trần | `lib/news/rss-fetcher.ts` | `DONE` (chưa commit) |
| `backfillDays`, bộ đếm | `lib/news/schemas.ts`, `app/api/news/cron/route.ts` | `DONE` (chưa commit) |
| Test | `tests/unit/news-freshness.test.ts`, `tests/route/news-sources-cron-route.test.ts` | `DONE` (chưa commit) |
| Script dọn bài cũ | `scripts/dismiss-stale-news.ts` (`yarn db:news-stale`) | `DONE` (chưa commit) |
| Docs / code-intel | `docs/DEPLOY_ENV.md`, `cris-workspace-map.json` | `DONE` (chưa commit) |

**`deploy_steps` (sau merge):**
1. Kiểm tra Vercel: `NEWS_CRON_MAX_ITEMS_PER_SOURCE` nếu đang đặt `10` thì trần vẫn là 10, xoá biến hoặc nâng lên.
2. Chạy `yarn db:news-stale` (dry-run trên Turso), Owner xem danh sách rồi mới `--apply`. **Đã chạy 2026-12-02:** dry-run ra 6 bài, đều từ `Release notes from next.js` (GitHub stable fallback); Owner chạy `--days 24 --apply`, đã bỏ qua 5 bài, giữ v16.4.6 (bản stable mới nhất).

---

## 4. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

| Kiểm tra | Trạng thái | Chi tiết |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | `Tuân thủ` | Route vẫn qua `CRON_SECRET` / `requireWriteAccess` (ADR-0019); worker không đổi (ADR-0016). |
| **Glossary** | `Tuân thủ` | News Source, News Item; không thêm thuật ngữ. |
| **Dual-Service / RAG** | `Không` | Chỉ Next.js. |
| **Database & Turso** | `Không` | Không đổi schema; script dọn chỉ sửa dữ liệu, Owner tự chạy. |
| **Code Intel & Doctor** | `Bắt buộc` | Cập nhật `FLOW_NEWS_RSS_CRON_SYNC`, `yarn intel status`. |

---

## 5. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | Cửa sổ thời gian | Nguồn mới 7 ngày, trần cứng 14 ngày, grace 48h | `2026-12-02` |
| 2 | Giới hạn 10 bài | Bỏ; thay bằng trần an toàn 30 mỗi nguồn mỗi lần quét | `2026-12-02` — đã lọc theo thời gian thì số lượng chỉ còn là trần |
| 3 | Bài không có ngày | Giữ giới hạn 10 riêng cho nhóm này | `2026-12-02` |
| 4 | Bộ đếm bỏ qua | Chỉ trả trong JSON, không thêm cột | `2026-12-02` — tránh migration Turso |
| 5 | Bài cũ đang trong inbox | Script dry-run, Owner duyệt rồi `--apply` | `2026-12-02` |
| 6 | Quét lùi thủ công | `backfillDays` chỉ cho quét một nguồn | `2026-12-02` |

---

## 6. Phát hiện Thực tế & Ghi chú Verify

- Verify 2026-12-02 (`f35da06` + diff chưa commit): `tsc`, eslint 6 file, `intel status`, `agents:sync --check`, `doctor --since HEAD --check` pass; Vitest news 35/35 pass. `yarn test` toàn bộ còn 2 fail ngoài diff: `tests/unit/chat-citations.test.tsx:120` (lặp lại, import SDK `roadmap-rag-assistant`, chưa xác minh có từ trước) và `tests/unit/m2-adversarial-stress.test.ts:609` (timing flake, chạy riêng pass). `yarn db:news-stale --local` dry-run chạy được (0 bài).
- Nguồn GitHub releases chỉ có prerelease mới: bản stable gần nhất có thể cũ hơn 14 ngày nên lần thêm nguồn đầu tiên có thể ra 0 bài; đúng chủ ý, dùng `backfillDays` khi cần.
