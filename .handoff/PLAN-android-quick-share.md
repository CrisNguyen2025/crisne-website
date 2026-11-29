# PLAN: Quick Share TikTok bằng bong bóng nổi (Android companion app)

- **Trạng thái:** `ARCHIVED` *(2026-11-29 Owner chọn làm quick share bằng PWA trước: service worker nhận share POST, không cần app. App Android (Phase A token + Phase B app/bong bóng) hoãn, chỉ quay lại nếu dùng thật thấy PWA vẫn chậm. Thiết kế bong bóng giữ ở mục 6 để dùng lại.)*
- **Ngày lập:** `2026-11-29` · **Cập nhật:** `2026-11-29`
- **Mốc codebase đối chiếu:** `main` @ `46db8fe`
- **Phạm vi liên quan:** `knowledge-acquisition`, `auth-security`, `tooling`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`docs/adr/0019-owner-only-site-no-public-news.md`](../docs/adr/0019-owner-only-site-no-public-news.md), [`tests/manual/news-inbox.md`](../tests/manual/news-inbox.md), [`.handoff/specs/assets/android-quick-share-bubble-wireframe.html`](./specs/assets/android-quick-share-bubble-wireframe.html)

---

## 1. Mục tiêu & Ranh giới

- **Mục tiêu cốt lõi:** Lưu video TikTok vào `/news` nhanh nhất có thể mà **không rời TikTok**. Hiện tại (PWA share target `app/manifest.ts` → `app/(news)/share/page.tsx` → `components/news/ShareTargetClient.tsx`) mất ~5 thao tác: Share → Khác → Crisne News → app mở full màn, đợi 2.5s nhảy sang `/news` → Back về TikTok.

Giới hạn quyết định hướng làm:
- PWA/WebAPK không vẽ được bong bóng trên app khác và không tự đóng sau share. Chỉ app native Android làm được (quyền "Hiển thị trên ứng dụng khác", `SYSTEM_ALERT_WINDOW`).
- Android 10+ chỉ app đang có focus mới đọc được clipboard. Bong bóng khi được chạm sẽ mở một Activity trong suốt (có focus) để đọc clipboard rồi đóng ngay. App đang hiện overlay được miễn chặn mở Activity từ nền.

| Cách | Thao tác | Rời TikTok? |
| :-- | :-- | :-- |
| Hiện tại (PWA) | Share → Khác → Crisne → đợi → Back | Có |
| Native share target "Lưu nhanh" | Share → Khác → Lưu nhanh | Không |
| **Bong bóng** | Share → **Sao chép liên kết** → chạm bong bóng | Không |

**Làm (In-Scope):**
- Phase A: token riêng `NEWS_SHARE_TOKEN` chỉ cho `POST /api/ingest` (middleware + route + test + docs env).
- Phase B: app Kotlin `android-quick-share/` gồm màn cài đặt, share target lưu ngầm, `IngestWorker` (WorkManager, retry khi mất mạng), bong bóng nổi đọc clipboard khi chạm, Quick Settings tile bật/tắt bong bóng.
- Phase C: đồng bộ `cris-workspace-map.json`, manual test N22–N25.

**Không làm (Out-of-Scope):**
- Không gỡ PWA share target, không đổi trang `/share`.
- Không iOS, không Play Store, không đọc màn hình TikTok qua Accessibility Service.
- Không dùng lại `ADMIN_API_KEY` trên điện thoại (master key, mất máy là lộ toàn quyền ghi).
- Không đổi luồng xử lý sau ingest (worker yt-dlp, Process tuần).
- Không chạm phạm vi đang khoá trong `AGENTS.md` (Cris AI).

---

## 2. Tiến độ Batch / Spec (`Living Progress`)

| Spec | Nhánh | Nội dung | Phụ thuộc | Trạng thái |
| :--- | :--- | :--- | :--- | :--- |
| [`TASK-android-quick-share-001`](./specs/TASK-android-quick-share-001.md) | `feat/android-quick-share` | Phase A: `NEWS_SHARE_TOKEN` cho `/api/ingest` | — | `READY` |
| `TASK-android-quick-share-002` | `feat/android-quick-share` | Phase B: app Android (cài đặt, share target, worker, bong bóng theo mục 6, tile) | `001` | Chưa viết (wireframe đã chốt) |
| `TASK-android-quick-share-003` | `feat/android-quick-share` | Phase C: code intel map, manual N22–N25 | `002` | Chưa viết |

---

## 3. Ma trận Đồng bộ & Xung đột (`cris-how-to-sync`)

Kết luận: 🟡 **CẢI THIỆN** — được làm, kèm các điều kiện dưới. Preflight `yarn intel how-to-sync` không thấy vi phạm ADR hay từ cấm Glossary.

| Kiểm tra | Trạng thái | Chi tiết / Yêu cầu đồng bộ |
| :--- | :--- | :--- |
| **ADRs & Bất biến** | `Có điều kiện` | ADR-0019 giữ nguyên: token là danh tính Owner, chỉ mở đúng 1 route ghi. Token fail-closed khi env trống, so sánh constant-time, rate limit khi sai. |
| **Glossary** | `Tuân thủ` | Dùng `NewsItem`, origin `share` có sẵn (`lib/news/schemas.ts:4`). "Quick share", "bong bóng" chỉ là tên UI, không vào Glossary. |
| **Dual-Service / RAG** | `Không` | Chỉ Next.js. Worker Python không đổi. |
| **Database & Turso** | `Không` | Không đổi schema. |
| **Env** | `Bắt buộc` | `NEWS_SHARE_TOKEN` trên Vercel, ghi vào `docs/DEPLOY_ENV.md`. |
| **Code Intel & Doctor** | `Bắt buộc` | Thêm `FLOW_NEWS_ANDROID_QUICK_SHARE`, giữ `FLOW_NEWS_PWA_SHARE_TARGET`; `yarn intel status`, `yarn doctor --since HEAD --check`. |
| **ADR mới** | `Chờ Owner` | Đề xuất ADR-0022 "Native Android companion + token ingest có phạm vi". Chỉ viết khi Owner đồng ý. |

---

## 4. Quyết định đã chốt (`Decision Log`)

| # | Vấn đề | Quyết định của Owner | Ngày & Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | Hướng làm | Chọn cách nhanh nhất: app native Android đi kèm PWA (bong bóng + share target lưu ngầm) | `2026-11-29` — PWA không làm được overlay |
| 2 | Thiết bị | Chỉ Android | `2026-11-29` |
| 3 | Auth của app | Token riêng `NEWS_SHARE_TOKEN`, chỉ nhận ở `/api/ingest`, không dùng `ADMIN_API_KEY` | `2026-11-29` — giảm blast radius khi mất máy |
| 4 | Phân phối | Sideload APK, build tại máy (`./gradlew assembleDebug`); CI hiện tại không build Android | `2026-11-29` |
| 5 | Kiểu bong bóng | Option A (chấm tròn nép mép), bản v2: phản hồi gọn bằng vòng viền, ✓, badge, chip nhỏ; kéo tự do có quán tính | `2026-11-29` — wireframe `android-quick-share-bubble-wireframe.html` |
| 7 | Làm app hay PWA | Làm PWA trước, không cài app: `share_target` POST `/share/quick` do `public/sw.js` trả trang tĩnh, gửi `/api/ingest` bằng cookie trong `waitUntil`, thử `window.close()`, mất mạng thì IndexedDB + Background Sync. Còn lại 1 lần vuốt Back nếu Chrome không cho đóng | `2026-11-29` — tránh sideload APK, token mới và Android SDK |
| 6 | Icon bong bóng | "Brand · giấy": giống icon PWA (nền giấy `#f7f7f5`, quầng `#d6eee4`, mark Cat-Ear của `NewsLogo` gradient `#0daf7a → #2cc777`) | `2026-11-29` — dễ nhận ra app khi đang xem video tối |

---

## 5. Phát hiện Thực tế & Ghi chú Verify (`Surprises & Discoveries`)

- `middleware.ts:20-39` trả 401 cho mọi `/api/*` khi chưa có session, trừ `x-admin-key` và cron có header. Bearer token cho `/api/ingest` phải được middleware cho qua (kiểm thật ở route), nếu không app luôn bị 401.
- `tests/route/news-ingest-route.test.ts` mock cả module `@/lib/auth/write-access`, nên helper token đặt ở `lib/auth/owner-access.ts` vẫn chạy thật trong test.
- Server đã chống trùng URL (`enqueueNewsUrl` trả `status: "duplicate"`), app chỉ cần chống bấm đúp trong 30s.
- Mark Cat-Ear tô gradient phải dùng `gradientUnits="userSpaceOnUse"` (hoặc `android:type="linear"` với toạ độ theo viewport trong vector drawable). Gradient theo bounding box làm mất hai gạch ngang vì nét ngang có bbox cao bằng 0.

---

## 6. Bong bóng đã chốt (đầu vào cho `TASK-android-quick-share-002`)

Nguồn hình: [`specs/assets/android-quick-share-bubble-wireframe.html`](./specs/assets/android-quick-share-bubble-wireframe.html) (mở trực tiếp, kéo thả được).

| Hạng mục | Hành vi |
| :-- | :-- |
| Hình | Tròn 52dp (tuỳ chọn 44dp), skin "Brand · giấy": nền giấy + quầng emerald, mark Cat-Ear 56% đường kính lấy path từ `components/news/NewsLogo.tsx`, đổ bóng nhẹ. |
| Kéo | Bám ngón 1:1. Dịch quá 6dp mới tính là kéo. |
| Thả | Quán tính theo vận tốc (giới hạn ~1800dp/s), lò xo hít vào mép trái/phải gần nhất, giữ độ cao nơi thả, không đè status bar / navigation bar, không bao giờ ra ngoài màn. Android: `FlingAnimation` + `SpringAnimation` (AndroidX DynamicAnimation) trên x/y của `WindowManager.LayoutParams`. |
| Nghỉ | Sau 2.5s nép nửa vào mép, mờ 45%. Chạm/kéo là trồi ra. Có tuỳ chọn tắt. |
| Chạm | Lún 0.9 + `HapticFeedbackConstants.CONFIRM`. Vòng mảnh trắng chạy quanh viền khi gửi; xong thì đầy vòng, icon đổi ✓ emerald 0.9s. Không đổi màu nền, không thông báo. |
| Trùng (`duplicate`) | Vòng mờ + ✓, chip "Đã có trong News" 1.2s. |
| Clipboard không có link | Lắc ngang 0.3s + chip "Clipboard không có link". Không gửi. |
| Mất mạng | Badge cam đếm link đang chờ (WorkManager), tự gửi khi có mạng, xong thì ✓ và badge biến mất. |
| Lỗi server | Badge đỏ "!" + lắc + chip "Chưa lưu · chạm để thử lại". Chạm lại gửi lại link lỗi. |
| Chạm lặp | Cùng URL trong 30s không gửi lại, chip "Vừa lưu rồi". |
| Nhấn giữ 500ms | Mở Crisne News (PWA `/news`). |
| Tắt | Khi kéo hiện vùng ✕ đáy màn; bong bóng vào gần 70dp thì hít vào, ✕ đỏ lên; thả là tắt service. Bật lại từ Quick Settings tile. |
| Chip | Hiện phía trong màn (bên trái nếu bong bóng ở mép phải và ngược lại). |
