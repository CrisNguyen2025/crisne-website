---
name: cris-how-to-sync
description: Thẩm định kiến trúc tiền kiểm theo khung 5W1H cho bất kỳ target nào (tính năng, thư viện, model, route, pattern, thuật ngữ) cần tích hợp vào repo crisne-website; phát hiện sớm YAGNI, xung đột (conflict/confusion) và hiệu ứng đồng bộ theo pha (sync effects), đưa ra kết luận NÊN / KHÔNG NÊN / CẢI THIỆN cùng kế hoạch đồng bộ dataset cris-code-intel.
---

# Cris How-To-Sync (`cris-how-to-sync`)

Quy chuẩn thẩm định kiến trúc tiền kiểm (Pre-Integration Compatibility & Sync Effect Guard) cho repository `crisne-website`. Đóng vai trò cổng kiểm soát **5W1H** trước khi bước sang lập Plan (`think` / `/plan`) hoặc giao Task Spec (`agent-handoff`), đảm bảo mọi đề xuất đều giải quyết đúng bài toán gốc, tuân thủ các Core ADRs (`ADR-0001..ADR-0022`), `GLOSSARY.md`, ranh giới phân quyền Actor, và giữ cho Code Intelligence (`cris-code-intel`) luôn đồng bộ.

---

## 🧭 Khung Thẩm Định 5W1H (Pre-Spec / Pre-Plan Gate)

`cris-how-to-sync` khóa chặt tầng **Thiết kế & Phạm vi** và chuẩn bị đầu vào sạch cho tầng **Thi công**:

| Yếu tố | Câu hỏi bắt buộc trả lời trong `cris-how-to-sync` | Đầu ra chuyển tiếp sang Plan / Task Spec |
| :--- | :--- | :--- |
| **WHY** | Giải quyết nỗi đau cụ thể nào mà hệ thống hiện tại chưa đáp ứng được? Có vi phạm YAGNI không? | Mục `Why` trong `## 1. Context & Architectural Intent` |
| **WHAT** | Target thuộc loại nào? Có trùng lặp module sẵn có hoặc dùng từ cấm `_Avoid_` trong `GLOSSARY.md` không? | Mục `Goal`, chuẩn hóa tên gọi & `Out of scope` |
| **WHO** | Chạm tới Actor runtime nào (`Owner` vs `Visitor`)? Ai chịu trách nhiệm bước kế tiếp (`Dev` duyệt ADR, `Architect` sửa Plan, hay `Executor` code)? | Ràng buộc quyền ghi ở `## 2. Invariants & Rules` + người nhận việc |
| **WHERE** | Thuộc Domain nào? Chạm các `Execution Flows` (`FLOW_*`), service (Next.js / Python / Worker) và tầng dữ liệu nào? | `Dependencies` (`FLOW_*`) & `boundaries.allowed_to_modify` |
| **WHEN** | Các hiệu ứng đồng bộ diễn ra ở pha nào: **Pre-code**, **In-commit**, hay **Post-merge**? | Tách phần In-commit vào `Checklist` và Post-merge vào `deploy_steps` |
| **HOW** | Cơ chế đồng bộ và lệnh kiểm chứng nào bắt buộc chạy (`notifyRoadmapChanged`, `db:push`, `doctor`, `intel`)? | Các bước đồng bộ & `verification_gate` |

---

## ⚡ Khi nào kích hoạt Skill

Kích hoạt `cris-how-to-sync` trong các tình huống sau:
- **Trước khi lập kế hoạch (`/plan`) hoặc viết code**: Khi user hoặc issue yêu cầu thêm một tính năng mới, cài thư viện npm/python, tạo bảng DB mới, hay thêm API endpoint.
- **Khi đánh giá ý tưởng / Refactoring**: "Có nên chuyển từ SQLite sang Postgres không?", "Có nên dùng Zustand thay React state không?", "Có nên cài Pinecone để tìm kiếm vector không?"
- **Trước khi bàn giao task (`agent-handoff`)**: Lead Architect (Claude Code) hoặc Executor (Antigravity/Codex) cần kiểm tra blast radius và danh sách các điểm bắt buộc phải sync cùng commit.
- **Khi phát hiện nguy cơ lệch chuẩn**: Phát hiện code hoặc PR sử dụng các thuật ngữ lạ, đặt tên sai với `GLOSSARY.md`, hoặc gọi trực tiếp giữa các tầng mà không qua Gateway.

---

## 🛠️ Công cụ Hỗ trợ CLI: `yarn intel how-to-sync`

Chạy từ thư mục gốc của repository:

```bash
# Quét nhanh tính tương thích của Target từ câu mô tả:
yarn intel how-to-sync "<mô tả target hoặc tính năng cần thêm>"

# Ví dụ thực tế:
yarn intel how-to-sync "Thêm thư viện Pinecone để tối ưu tìm kiếm vector cho bài học"
yarn intel how-to-sync "Thêm trường metadata vào RoadmapItem và gọi hook re-index"
yarn intel how-to-sync "Tạo API route cho phép Visitor ghi chú trực tiếp vào database"
```

CLI sẽ đối chiếu tự động với:
1. Danh sách từ cấm (`_Avoid_`) trong `GLOSSARY.md`.
2. Bảng các bất biến và ranh giới hệ thống từ các Core ADRs.
3. Các Data Models, Routes và Domains hiện có trong `cris-workspace-map.json`.
4. Xuất kết quả sơ bộ và danh sách luồng bị ảnh hưởng (Affected Execution Flows).

---

## 📋 Quy Trình Thao Tác Chuẩn 4 Bước (SOP)

### Bước 1: Thẩm định `WHY` (Necessity / YAGNI Gate) & Phân loại `WHAT`
1. **Kiểm tra `WHY` trước tiên**:
   - Nêu rõ bài toán gốc mà Target giải quyết là gì và vì sao cấu trúc hiện tại chưa gánh được.
   - Nếu Target chỉ thêm độ phức tạp/abstraction/dependency mà không giải quyết nhu cầu thực tế (YAGNI), hoặc chi phí đồng bộ lớn hơn giá trị mang lại → Kết luận `🔴 KHÔNG NÊN` ngay, kể cả khi không vi phạm ADR nào.
2. **Phân loại `WHAT`** theo 1 trong 6 nhóm:
   - `FEATURE`: Tính năng nghiệp vụ mới (e.g. quiz tương tác, shareable badge).
   - `DEPENDENCY_LIB`: Thư viện npm hoặc python mới (e.g. zustand, pinecone, prisma-extension).
   - `MODEL_SCHEMA`: Bảng dữ liệu, quan hệ hoặc trường mới trong `prisma/schema.prisma`.
   - `API_ROUTE`: Endpoint mới trên Next.js App Router hoặc FastAPI backend.
   - `ARCHITECTURE_PATTERN`: Mẫu kiến trúc (caching Redis, background queue, websocket).
   - `VOCABULARY_CONCEPT`: Khái niệm hoặc thuật ngữ domain mới xuất hiện trong UI/Code.

### Bước 2: Chạy Tiền kiểm Tự động (Automated Pre-flight)
Chạy lệnh CLI:
```bash
yarn intel how-to-sync "<mô tả chi tiết target>"
```
Ghi nhận kết quả sơ bộ: Có phát hiện từ cấm trong Glossary không? Có vi phạm keyword bất biến nào không? Có tác động đến Domain và `Execution Flow` (`FLOW_*`) cốt lõi nào không?

### Bước 3: Phân tích Chuyên sâu (`WHO`, `WHERE`, `HOW` Check)
Đối chiếu với [Cẩm nang Bất biến](./references/ARCHITECTURAL_INVARIANTS.md):
1. **Kiểm tra ADR, Invariants & Actor Boundary (`WHO` - Runtime)**:
   - Có vi phạm ranh giới AI Microservice Python (ADR-0001) hay tính độc lập của `news-ingest-worker` (ADR-0016)?
   - Có vi phạm bảo vệ quyền ghi của Actor `Owner`, cổng proxy `/api/roadmap-assistant/[...path]`, hoặc quy tắc Owner-Only Site / `/p/` Publication link (ADR-0002, ADR-0019, ADR-0022)?
   - Có vi phạm định dạng Vector Embeddings Gemini (`gemini-embedding-001` 3072d ở Abot; 768d ở Cris AI — ADR-0004)?
   - Có vi phạm cơ chế in-memory vector search của Abot (ADR-0006)?
   - Có làm lệch cấu trúc Topic ➔ Section ➔ Lesson (ADR-0009)?
   - Có đưa giá trị tùy tiện vào Lesson Status (`target`, `learning`, `known` — ADR-0010) hoặc vi phạm cơ chế cách ly `OwnerMemory` (ADR-0020)?
2. **Kiểm tra Xung đột & Trùng lặp (`WHAT` - Redundancy)**:
   - Repo đã có module giải quyết việc này chưa? (R2 client có sẵn, Lexical có sẵn, DAG executor có sẵn, NextAuth có sẵn).
3. **Xác định Phạm vi & Ma trận Hiệu ứng Đồng bộ (`WHERE` & `HOW`)**:
   - Cần thay đổi cả Next.js và Python service không?
   - Cần gọi `notifyRoadmapChanged()` (bọc `after(requestRagReindex)`) khi sửa Topic/Lesson/Section, hay `notifyOwnerMemoryChanged()` không?
   - Cần cập nhật `prisma/schema.prisma`, chạy migration Turso (`yarn db:push`) và `scripts/export-test-schema.ts` không?
   - Có biến môi trường mới cần bổ sung vào `docs/DEPLOY_ENV.md` (chỉ nêu tên biến, không đọc/in secret) không?
   - Cần thêm từ vựng mới vào `GLOSSARY.md` hay viết ADR mới không?
4. **Tình trạng sức khoẻ vùng code bị chạm**: chạy `yarn doctor --scope <ui|next|rag|worker>` (skill `cris-doctor`). Finding `bug`/`risk` nằm trong file target sẽ sửa thì ghi vào báo cáo, để plan quyết định sửa kèm hay để lại.

### Bước 4: Xuất Báo Cáo Quyết Định — Chốt `WHO` (Owner) & `WHEN` (3 Pha Đồng Bộ)
Tổng hợp và đưa ra 1 trong 3 kết luận dứt khoát:
- 🟢 **NÊN (APPROVED)**: Giải quyết đúng nhu cầu (`WHY`), phù hợp kiến trúc, không xung đột bất biến. Chỉ rõ có thể chuyển sang lập Plan (`think`) hoặc Task Spec (`agent-handoff`).
- 🔴 **KHÔNG NÊN (REJECTED)**: Thừa thãi (YAGNI), vi phạm bất biến cốt lõi, phá vỡ ranh giới bảo mật, hoặc duplicate nặng nề chức năng đã có. Nêu giải pháp thay thế chính quy.
- 🟡 **CẢI THIỆN / ĐIỀU CHỈNH (CONDITIONAL)**: Ý tưởng hợp lý nhưng cần nắn dòng: đổi tên theo Glossary, bọc qua Proxy thay vì gọi direct, chốt thêm ADR, hoặc bổ sung bước đồng bộ bắt buộc. Chỉ rõ **ai cần hành động tiếp theo** (`Dev` chốt quyết định/ADR trước hay `Architect` nắn luôn trong Plan).

Phân tách toàn bộ Sync Effects theo **3 pha thời điểm (`WHEN`)**:
1. **Pre-code**: Việc phải chốt trước khi code (cập nhật `GLOSSARY.md`, viết/duyệt ADR mới, xin phép cài dependency mới).
2. **In-commit**: Việc đi cùng branch/commit code (sửa code, schema, test schema, `cris-workspace-map.json`).
3. **Post-merge (`deploy_steps`)**: Việc chạy ngoài repo sau khi merge (push Turso DB, cấu hình ENV trên Vercel/Render, re-index) — ánh xạ thẳng sang trường `deploy_steps` của `.handoff/specs/TEMPLATE-TASK.md`.

---

## 📝 Mẫu Báo Cáo Chuẩn (Assessment Report Template)

````markdown
# 🛡️ CRIS TARGET ASSESSMENT: [Tên Target]

- **Why (Bài toán gốc & YAGNI)**: [Nêu vấn đề thực tế cần giải quyết & lý do cấu trúc hiện tại chưa đáp ứng]
- **What (Phân loại)**: [FEATURE | DEPENDENCY_LIB | MODEL_SCHEMA | API_ROUTE | PATTERN | VOCABULARY]
- **Where (Domain & Affected Flows)**: [Domain tiếp nhận + danh sách `FLOW_*` bị chạm]
- **Who (Actor & Action Owner)**: [Actor runtime: Owner / Visitor] · [Bước tiếp theo thuộc về: Dev duyệt / Architect lập Plan / Executor thực thi]
- **KẾT LUẬN CUỐI CÙNG**: [🟢 NÊN / 🔴 KHÔNG NÊN / 🟡 CẢI THIỆN]

---

### 1. Phân Tích Nhu Cầu, Xung Đột & Nhầm Lẫn (WHY / WHAT / WHO)
- **Necessity & Fit (WHY)**: [Đánh giá tính cần thiết, chi phí vs lợi ích, rủi ro YAGNI]
- **ADRs & Actor Invariants (WHO / Rules)**: [Chi tiết các ADR và ranh giới Owner/Visitor tuân thủ hoặc vi phạm]
- **Glossary & Semantics (WHAT)**: [Kiểm tra từ ngữ chuẩn vs danh sách _Avoid_]
- **Trùng lặp Khả năng & Doctor Health**: [So với module sẵn có + tóm tắt finding từ `yarn doctor --scope` nếu có]

### 2. Ma Trận Hiệu Ứng Đồng Bộ Theo Pha (WHERE / WHEN / HOW)

#### Pha A — Pre-code (Chốt trước khi viết code)
- [ ] **Core Docs & Approval**: [Cập nhật GLOSSARY.md / soạn ADR mới / xin duyệt dependency mới nếu có]

#### Pha B — In-commit (Đi cùng commit trong repo)
- [ ] **Dual-Service Sync**: [Next.js route/action + Python FastAPI router/Pydantic schema]
- [ ] **Schema & Test Sync**: [Cập nhật prisma/schema.prisma + chạy scripts/export-test-schema.ts]
- [ ] **RAG / Memory Hook Sync**: [Gắn notifyRoadmapChanged() hoặc notifyOwnerMemoryChanged() đúng điều kiện]
- [ ] **Observability & Env Docs Sync**: [Langfuse trace tags + ghi tên biến mới vào docs/DEPLOY_ENV.md]
- [ ] **Code Intelligence Sync**: [Cập nhật cris-workspace-map.json + CRIS_WORKSPACE_MAP.md]

#### Pha C — Post-merge (`deploy_steps` khi handoff)
- [ ] **Production DB Migration**: [Chạy yarn db:push / push-turso-schema lên Turso]
- [ ] **Runtime Environment**: [Cấu hình biến môi trường trên Vercel / Render]
- [ ] **Knowledge Index**: [Chạy re-index / yarn check:knowledge-index nếu thay đổi dữ liệu bài học]

### 3. Kế Hoạch Đồng Bộ Code Intelligence (cris-code-intel Spec)
Cung cấp JSON spec để tích hợp vào `.agents/skills/cris-code-intel/data/cris-workspace-map.json`:
```json
{
  "newEntryPoints": [...],
  "newExecutionFlows": [...],
  "updatedDataModels": [...]
}
```
Kiểm tra lại độ tươi sau khi hoàn thành với: `yarn intel status`.
````
