# PLAN: Topic lưu JD share từ Facebook

- **Trạng thái:** `IN_PROGRESS` (Phase 1 xong; Phase 2 code xong 2026-12-21, chưa deploy; Phase 3 hoãn)
- **Ngày lập:** 2026-12-21 · **Cập nhật:** 2026-12-21
- **Mốc codebase đối chiếu:** `main` @ `7891d48`
- **Phạm vi liên quan:** `knowledge-acquisition`
- **Tài liệu liên hệ:** [`GLOSSARY.md`](../GLOSSARY.md), [`ADR-0031`](../docs/adr/0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md), [`.handoff/BACKLOG.md`](./BACKLOG.md)

---

## 1. Mục tiêu & Ranh giới

Owner share JD từ Facebook vào CGent, rồi gom vào một Topic để biết thị trường đang cần kỹ năng gì theo từng vai trò.

**Làm:**
- Một Topic `Thị trường tuyển dụng`, mỗi Lesson là một nhóm vai trò, nội dung có Provenance trỏ về từng tin JD.
- Loại nội dung `tuyen-dung` để worker giữ thông tin JD và `/news` lọc được.
- Quy trình gom bằng một câu lệnh `cgent` trong coding agent.

**Không làm:**
- Tự động ghi từ worker vào Topic (ngược `ADR-0031`).
- Theo dõi ứng tuyển: hạn nộp, trạng thái hồ sơ, nhắc lịch.
- Crawl nhóm Facebook, đăng nhập Facebook, thêm bảng hoặc cột DB.

---

## 2. Hiện trạng đã kiểm tra

- Tin share từ Facebook tạo News Item, không tự vào Topic. Topic chỉ chứa Lesson, nên phải qua bước chưng cất.
- Prompt worker liệt "tuyển dụng" vào nhiễu cần loại bỏ (`news-ingest-worker/news_worker/summarizer.py:48`). Profile Facebook chỉ giữ "kinh nghiệm thực tế, công cụ, số liệu" (`resolve_source_profile`).
- Mẫu thật: tin JD "Senior AI Engineer / AI Tech Lead, Texas" share ngày 2026-12-20 còn 3 ý chung chung, không có kỹ năng, kinh nghiệm hay lương. MCP trả `rawText: null` cho tin này. Bài gốc mở công khai có đủ kỹ năng và hình thức làm việc. Nguyên nhân chính là `og:description` chỉ có 201 ký tự đầu, xác nhận ở Phase 2.
- Extractor Facebook lấy nội dung từ thẻ `og:description`, không phải toàn văn bài (`extractors/facebook.py`). Bài trong nhóm kín hoặc cần đăng nhập báo `[LOGIN_WALL]`.
- Tin share không bị dọn tự động. Chỉ tin đã `dismissed` mới bị xoá (`lib/news/lifecycle.ts:22`).
- Trước Phase 1, 11 Topic hiện có chưa có Topic nào về tuyển dụng.

---

## 3. Thiết kế Topic

- **Title:** `Thị trường tuyển dụng`
- **Description:** "Yêu cầu tuyển dụng thật của ngành phần mềm, gom từ các JD Owner lưu để thấy kỹ năng nào được đòi hỏi nhiều theo từng vai trò. Kiến thức của từng kỹ năng nằm ở topic tương ứng."
- **Lesson đầu tiên:** `Yêu cầu tuyển dụng AI Engineer`, tạo từ JD Texas. Vai trò khác (Frontend, Backend, Full-stack, ...) chỉ tạo khi có JD đầu tiên.
- **Section:** chưa tạo. Cân nhắc khi Topic có hơn 8 Lesson.

Khung mỗi Lesson:

| H2 | Nội dung | Cách ghi khi có JD mới |
| :--- | :--- | :--- |
| `## Kỹ năng được yêu cầu` | Kỹ năng kèm số JD nhắc tới, tách bắt buộc và ưu tiên | `replace_h2` |
| `## Kinh nghiệm và mức lương` | Số năm, cấp bậc, khoảng lương, địa điểm, remote. JD không ghi lương thì nói rõ | `replace_h2` |
| `## Khoảng trống so với CGent` | Kỹ năng thị trường cần mà chưa có Lesson; có rồi thì nối `relates` | `replace_h2` |
| `## Các JD đã gom` | Mỗi JD một dòng: công ty, vị trí, ngày lưu, link gốc | `existing_h2` |

Quy ước:
- Lesson giữ `status: "target"`. `known` sẽ bị đưa vào lịch ôn, còn `learning` bị nhắc sau 14 ngày.
- Không đặt tên công nghệ (React, LangGraph, ...) trong title Lesson hoặc Topic. Radar so khớp theo title và section (`techstack_radar.py:200`), nên tên công nghệ ở đó làm radar hiểu nhầm là Owner đang học.
- Không chép số điện thoại hay email cá nhân của người tuyển vào Lesson; link gốc là đủ.

---

## 4. Các phase

### Phase 1: Tạo Topic và gom JD đầu tiên (không sửa code) · XONG 2026-12-21

1. Tạo Topic theo mục 3.
2. Lấy đủ nội dung JD Texas: thử mở bài gốc, không đọc được thì Owner dán nội dung.
3. Tạo Lesson `Yêu cầu tuyển dụng AI Engineer` qua `cgent_distill_news_to_lesson`, có Provenance.

**Xong khi:** Lesson hiện trong Topic, mở được nguồn JD từ Provenance, tin JD hiện Lesson đã liên kết.

Kết quả: Topic `/thi-truong-tuyen-dung`, Lesson `yeu-cau-tuyen-dung-ai-engineer`, 9 Provenance, nối `relates` tới 3 Lesson của Topic AI Agent. Khi gom, tin JD tự chuyển sang Đã lưu và lưu trữ.

Ghi chú cho Phase 3: câu dẫn `text` của khối `bullet_list` không được ghi vào Lesson, nên mọi thông tin phải nằm trong `items`.

### Phase 2: Loại nội dung `tuyen-dung` (sửa code) · CODE XONG 2026-12-21, CHƯA DEPLOY

| File | Thay đổi |
| :--- | :--- |
| `news-ingest-worker/news_worker/schemas.py` | Thêm `tuyen-dung` vào `ContentType` và `CONTENT_TYPE_TAGS` |
| `news-ingest-worker/news_worker/summarizer.py` | Bài có chủ đề chính là tuyển dụng: giữ vai trò, kỹ năng bắt buộc/ưu tiên, kinh nghiệm, lương, địa điểm, hình thức, cách ứng tuyển. Quảng cáo tuyển dụng chèn trong bài kỹ thuật vẫn bị bỏ. Chỉnh profile `facebook_post` cho khớp |
| `news-ingest-worker/news_worker/extractors/facebook.py` | Bổ sung khi làm, Owner duyệt: `og:description` bị cắt thì lấy toàn văn trong JSON của chính trang đó, chỉ nhận đoạn bắt đầu bằng đúng mô tả. Áp dụng cho mọi bài Facebook; không tìm thấy thì giữ đoạn ngắn |
| `lib/news/content-type.ts`, `lib/news/schemas.ts` | Thêm `tuyen-dung`, nhãn "Tuyển dụng". Bộ lọc `/news` và chip ở màn share tự hiện theo hằng số này |
| `packages/cgent-mcp/src/tools/memory-news-tools.ts` | Thêm vào `CONTENT_TYPE_TAGS`, nếu thiếu thì tag này bị dùng làm từ khoá tìm Lesson |

Test: worker nhận `contentType: "tuyen-dung"` và đặt tag này đứng đầu; schema TS chấp nhận giá trị mới; `deriveMatchKeywordQuery` bỏ qua tag này. Trước khi sửa, chạy impact analysis theo `AGENTS.md`.

Deploy: Next.js trước, worker sau. Không migration, không ENV mới. Build lại `cgent-mcp` ở máy local.

**Xong khi:** `verify-ci` pass; tóm tắt lại 1 JD và 1 bài kỹ thuật có chèn quảng cáo tuyển dụng, JD giữ đủ các trường có trong bài gốc, bài kỹ thuật không dính nội dung tuyển dụng.

Kết quả verify (trên working tree, chưa commit):
- `tsc`, `eslint` file đổi, Vitest, pytest worker (101), `doctor --since HEAD --check`, `intel status`: pass.
- JD Texas chạy thật qua extractor và LLM: 1.247 ký tự thay vì 201. Với prompt cuối, 2/2 lượt giữ đủ kỹ năng và dự án, không chép liên hệ; 1/2 lượt thiếu ý "lương thỏa thuận".
- Bài kỹ thuật (mẫu tự soạn) có chèn tin tuyển dụng: 2/2 lượt không dính nội dung tuyển dụng.
- Chưa kiểm: nhãn "Tuyển dụng" trên giao diện thật, worker production, bài Facebook ngoài JD này.

### Phase 3: Lệnh gom JD · HOÃN 2026-12-21

Owner hoãn: lọc nhãn "Tuyển dụng" trong `/news` đã đủ để lưu và xem lại. Khi cần cập nhật Topic, nhắn agent "cgent gom các JD mới vào Topic" và làm theo mục 3. Làm phase này khi việc gom trở nên thường xuyên.

Thêm một mục vào skill `cgent` (`~/.claude/skills/cgent/SKILL.md`, ngoài repo) cho câu `cgent gom JD`:

1. Lấy tin có tag `tuyen-dung` chưa liên kết Lesson.
2. Đọc nội dung. Tin nào thiếu yêu cầu công việc thì hỏi Owner dán JD, không suy đoán.
3. Chọn Lesson theo vai trò, cập nhật bốn mục H2, ghi Provenance.
4. Báo lại: JD nào vào Lesson nào, kỹ năng nào mới xuất hiện, JD nào bị bỏ qua và lý do.

**Xong khi:** share 2 JD thật (một vai trò đã có, một vai trò mới), chạy lệnh một lần, cả hai vào đúng Lesson; chạy lần hai không ghi trùng.

---

## 5. Quyết định

| # | Vấn đề | Quyết định | Căn cứ |
| :--- | :--- | :--- | :--- |
| 1 | Mục đích lưu JD | Xem thị trường cần gì, mỗi Lesson là một vai trò | Owner chốt 2026-12-21 |
| 2 | Cách đưa vào Topic | Share như cũ, gom bằng lệnh `cgent` | Owner chốt 2026-12-21, khớp `ADR-0031` |
| 3 | Worker | Thêm loại nội dung tuyển dụng | Owner chốt 2026-12-21 |
| 4 | Tên Topic | `Thị trường tuyển dụng` | Owner chốt 2026-12-21 |
| 5 | Lệnh `cgent gom JD` (Phase 3) | Hoãn, gom bằng câu nhắn thường khi cần | Owner chốt 2026-12-21, mới có 1 JD |

---

## 6. Rủi ro

| Rủi ro | Cách xử lý |
| :--- | :--- |
| Facebook chỉ trả một đoạn ngắn hoặc đòi đăng nhập, sửa prompt cũng không đủ dữ liệu | Khi share, dán phần yêu cầu vào ghi chú (màn share giới hạn 500 ký tự) hoặc dán JD vào chat khi gom |
| JD là ảnh chụp | Dùng phân tích `vision` đã có cho bài Facebook |
| Prompt mới làm bài kỹ thuật dính quảng cáo tuyển dụng | Chỉ áp dụng khi tuyển dụng là chủ đề chính; có ca kiểm tra ở Phase 2 |
| Cbot trích Lesson JD khi được hỏi kiến thức kỹ thuật, vì Topic này nằm chung kho tìm kiếm | Mới thử tìm kiếm 1 câu ("AI Agent và RAG hoạt động thế nào"): Lesson JD không nằm trong kết quả. Chưa thử câu trả lời thật trên Cbot; nếu lẫn thì lập task riêng |
| `/digest` gợi ý Lesson JD làm bài học tiếp theo vì có `status: "target"` | Topic đứng cuối (`order` 12); hàng đợi ngày 2026-12-21 không có Lesson này |
| Số JD còn ít, dễ kết luận sai về thị trường | Luôn ghi số JD làm mẫu cạnh mỗi nhận định |
