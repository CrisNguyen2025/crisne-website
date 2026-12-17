# BRIEF: Chuẩn hoá Sườn Section 5W1H cho CGent Topics & Rà độ phủ Topic Go

- **Ngày tạo:** 2026-12-16
- **Trạng thái:** `DONE · Owner chốt và thực thi 2026-12-16` (kết quả ở mục 6; mục 2–4 giữ nguyên làm bối cảnh)
- **Phạm vi:** Quy chuẩn khởi tạo Topic mới (`TOPIC_TEMPLATE.md`, `cgent://contracts/editorial`) và độ phủ bản nền của Topic `Go` trên CGent.

## 1. Bối cảnh & Diễn biến vừa hoàn tất

Trong phiên 2026-12-16 trên CGent (qua MCP `cgent`), đã hoàn tất các bước sau:

1. **Topic `Python` (`python`, 6 Section · 18 bài):** Đã chuẩn hoá bám sát 100% tài liệu gốc `https://docs.python.org/3/` (Python 3.13); 11 bài thuộc hệ sinh thái Backend/AI (`FastAPI`, `Pydantic v2`, `httpx`, `SQLite/aiosqlite`, `SQLAlchemy 2.0`, `NumPy`, `pytest`, `uv`/`Ruff`/`mypy`, `Docker`) đã được tách và chuyển toàn bộ sang Topic **`Backend`** (`backend-gup-ti`, 4 Section · 11 bài) kèm liên kết `prerequisite` từ `Python` → `Backend` → `Next.js` / `Ai Agent`.
2. **Topic `Go` (`go`, 6 Section · 18 bài, 16 `prerequisite`):** Đã tạo mới bám sát 100% `https://go.dev/doc/` và `https://pkg.go.dev/std` (cập nhật Go 1.24–1.26, `status: target`, `0` `editorialWarnings`).
   - 6 Section hiện có:
     1. *Nền tảng Ngôn ngữ & Cấu trúc Dữ liệu (Spec & Effective Go)* (3 bài)
     2. *Struct, Method, Interface & Generics* (3 bài)
     3. *Xử lý Lỗi, Defer & Thiết kế Package / Modules* (3 bài)
     4. *Đồng thời & Mô hình Bộ nhớ (Concurrency & Memory Model)* (3 bài)
     5. *Thư viện Chuẩn Cốt lõi (Standard Library)* (3 bài)
     6. *Kiểm thử, Hiệu năng & Toolchain Go* (3 bài)
3. **Đã chuẩn hoá `Topic.description` & tạo template v1 (`Official-Docs-First`):**
   - Sửa `Topic.description` của `Go`, `Python`, `Backend` sang dạng **1–2 câu giới thiệu ngắn về bản chất chủ thể** (không liệt kê lại mục lục Section hay nhồi tên API lẻ, vì `components/roadmap/TopicEditorialPage.tsx:769-773` render plain text cỡ lớn `sm:text-lg` ngay dưới `<h1>`).
   - Đã thêm mục **5. Chuẩn Khởi tạo Topic mới & Scan Tài liệu gốc** vào `packages/cgent-mcp/src/editorial-contract.ts` (kèm test trong `tests/unit/cgent-mcp-editorial-contract.test.ts` và đã chạy `yarn mcp:build`).
   - Đã tạo `~/.agents/skills/cgent/references/TOPIC_TEMPLATE.md` và nối từ `~/.agents/skills/cgent/SKILL.md` + `references/EDITORIAL_CONTRACT.md`.

## 2. Câu hỏi mở cần trao đổi & phản biện tiếp

Owner đặt câu hỏi kiến trúc tri thức cho toàn bộ CGent:
- **Có nên tạo một bộ khung sườn Section chuẩn theo tư duy 5W1H** (đi từ khái niệm/bản chất → cơ chế → cách làm việc với nó hiệu quả → giới hạn/trade-offs → kiểm thử/vận hành) dùng chung cho mọi Topic không?
- **Topic `Go` hiện có 6 Section (18 bài) đã đủ chưa**, hay đang nén quá chặt / thiếu mảng cốt lõi nào của `go.dev/doc/`?

### Hiện trạng so sánh các Topic trên CGent
- `frontend`: 8 Section · 24 bài
- `harness`: 6 Section · 21 bài
- `python`: 6 Section · 18 bài
- `go`: 6 Section · 18 bài
- `nextjs`: 5 Section · 15 bài
- `backend-gup-ti`: 4 Section · 11 bài
- `ai-agent`: 13 bài (chưa chuẩn hoá đồng đều theo official docs)

## 3. Phân tích sơ bộ & Phương án đang đề xuất

### Ba mô hình khung sườn Section
1. **Mô hình 1 (Tự do theo mục lục official docs):** Bám sát tài liệu gốc nhưng dễ rơi vào bố cục kiểu từ điển A–Z, dễ quên góc *Why / Idioms / Cách làm việc hiệu quả*.
2. **Mô hình 2 (Cố định cùng 1 bộ tên Section 5W1H cho mọi Topic):** Đồng nhất tuyệt đối nhưng gượng khi áp vào Topic đặc thù (như `Harness` có `Templates`, `Harness Designs`; `Next.js` có `Cache Components`) và làm yếu tín hiệu từ khoá domain cho RAG.
3. **Mô hình 3 (Đang khuyến nghị — Xương sống 5W1H mềm + Tên Section theo domain):**
   - Cố định **trình tự 5 chặng nhận thức 5W1H** làm checklist bắt buộc khi lên dàn ý Topic mới:
     1. *What / Why:* Bản chất, triết lý thiết kế, mô hình nền tảng và bài toán phù hợp.
     2. *How it works:* Kiểu dữ liệu, cơ chế thực thi/bộ nhớ, vòng đời, xử lý lỗi và cấu trúc module.
     3. *How to work effectively:* Idioms chính thống, mẫu thiết kế cốt lõi và thư viện chuẩn hằng ngày.
     4. *When / Limits:* Trade-offs, cạm bẫy ngầm (gotchas), bảo mật và giới hạn hiệu năng.
     5. *Verify & Ship:* Kiểm thử, gỡ lỗi, profiling/observability và toolchain/vận hành chuẩn.
   - Mỗi chặng ánh xạ linh hoạt thành 1–2 `Section` (tổng 5–8 `Section`), đặt tên Section bằng **thuật ngữ chính thống của từng chủ thể**, không dùng nhãn 5W1H chung chung.

### 3 khoảng trống đề xuất rà thêm cho Topic `Go` (nếu mở rộng từ 6 → 7 Section / 21 bài)
1. **Bài mở đầu chặng *What / Why* & Idioms:** *Triết lý Thiết kế Go & Làm việc Hiệu quả theo Effective Go* (Go Proverbs, vì sao bỏ kế thừa/exception, lỗi tư duy hay gặp khi chuyển từ OOP sang Go).
2. **Bảo mật & Mạng nền tảng trong Stdlib:** `crypto/rand`, `crypto/subtle`, `crypto/tls`, `net/netip`.
3. **Metaprogramming & Tầng thấp:** `reflect`, `go generate`, ranh giới/chi phí của `cgo`.

## 4. Điểm cần agent tiếp quản phản biện & chốt với Owner

1. Phản biện Mô hình 3 (Xương sống 5W1H mềm): có tình huống nào cần **1 Section mở đầu cố định** (ví dụ *"Tư duy & Làm việc hiệu quả"*) cho mọi Topic ngôn ngữ/framework không, hay giữ hoàn toàn mềm theo 5 chặng?
2. Quyết định phạm vi áp dụng: chỉ cập nhật vào `TOPIC_TEMPLATE.md` + `editorial-contract.ts` cho Topic mới, hay chuẩn hoá lại cả `Go` (và `Python`, `Frontend`, `Next.js`)?
3. Với Topic `Go`: giữ gọn 6 Section / 18 bài làm Base hay mở rộng thêm 3 bài trên thành 7 Section / 21 bài?
4. Kiểm tra phần thay đổi đang chưa commit trong working tree (`packages/cgent-mcp/src/editorial-contract.ts` và `tests/unit/cgent-mcp-editorial-contract.test.ts` — lưu ý working tree hiện còn có các thay đổi News Agent song song từ nhánh làm việc khác, không gộp nhầm khi commit).

## 5. Tài liệu & File liên quan

- `~/.agents/skills/cgent/SKILL.md`
- `~/.agents/skills/cgent/references/EDITORIAL_CONTRACT.md`
- `~/.agents/skills/cgent/references/TOPIC_TEMPLATE.md`
- `packages/cgent-mcp/src/editorial-contract.ts`
- `tests/unit/cgent-mcp-editorial-contract.test.ts`
- `components/roadmap/TopicEditorialPage.tsx` (dòng 769–773: nơi render `topic.description`)
- Dữ liệu live trên CGent qua MCP: `cgent_list_topics({ topicSlug: "go" | "python" | "backend-gup-ti" | "nextjs" | "frontend" | "harness" })`

## 6. Quyết định đã chốt & Kết quả (2026-12-16)

1. **Khung Section:** không dùng 5W1H làm khung, không có Section mở đầu cố định. Section theo mục lục tài liệu gốc; 5 câu hỏi chỉ là bước audit độ phủ sau khi có dàn ý. Lý do: khung `## H2` của Lesson đã mang 5W1H, và `Frontend` / `Backend` / `Harness` không khớp trình tự 5 chặng.
2. **Topic `Go`:** giữ 6 Section, từ 18 lên 20 bài, cập nhật tới Go 1.27.
   - Bài mới: *Triết lý Thiết kế Go* (nguồn `go.dev/doc/faq`) và *Cơ sở dữ liệu quan hệ với database/sql* (tách từ bài JSON).
   - Sửa chỗ sai: Generics (generic method), Memory Model (data race, chi phí Race Detector), Toolchain (`shadow`, `//go:build`, `go doc -http`), String (số byte), defer (`nil` `*os.File`), I/O (`openat2`, ví dụ băm bị cắt ngầm).
   - Bổ sung: `encoding/json/v2`, coverage, Green Tea GC, `goroutineleak`, PGO, `errors.AsType`, `wg.Go`, `go generate`.
   - Để Phase 2: `crypto` / `tls` / `netip`. Không tạo bài: `reflect`, `cgo`.
3. **Phạm vi:** chuẩn mới áp cho Topic mới (`editorial-contract.ts` mục 5, `TOPIC_TEMPLATE.md`, `EDITORIAL_CONTRACT.md`). Topic cũ không xếp lại Section; đã viết lại description của `Go`, `Python`, `Next.js`, `Frontend`.
4. **Chưa kiểm chứng bằng toolchain:** generic method và phần API chỉ có ở Go 1.26–1.27 được đối chiếu release notes, chưa biên dịch vì máy có Go 1.25.6 (`encoding/json/v2` đã chạy thử qua `GOEXPERIMENT=jsonv2`).
