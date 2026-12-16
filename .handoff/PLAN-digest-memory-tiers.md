# PLAN: Digest · Ôn theo mục và bậc nhớ

- **Trạng thái:** `APPROVED` 2026-12-16 (nền `d2dd7e2`). Spec: [đợt 1](./specs/TASK-digest-memory-tiers-001.md) · [đợt 2](./specs/TASK-digest-memory-tiers-002.md) · [đợt 3](./specs/TASK-digest-memory-tiers-003.md). Code cả 3 đợt đã xong và merge vào `main` 2026-12-17. Còn lại ở mục 10.
- **Vai:** Claude Code làm trọn từ plan tới code (Owner giao lại 2026-12-16, Antigravity CLI chưa đăng nhập). Ba đợt gộp một nhánh.
- **Nối tiếp:** [Phiên một tay](./PLAN-digest-one-hand.md) · [Câu hỏi A/B/C](./PLAN-digest-interactive-abc.md)
- **Thay đổi bất biến đang có:** hai plan trên quy định `/digest` không ghi DB. Plan này cho ghi lịch ôn, nên cần ADR mới (mục 8).

## 1. Mục tiêu

Ôn xong một bài thì lịch của bài đó thay đổi thật, lần sau hỏi phần khác của bài, và phần đã quên được hỏi lại.

Không làm: streak, điểm thưởng, bảng xếp hạng, biểu đồ, tính giờ, push notification, gọi LLM khi ôn, lịch sử từng lần trả lời, thẻ kiểu Anki cho từng ý.

## 2. Hiện trạng đo được

Đo ngày 2026-12-16 trên Turso, chỉ đọc. 169 Lesson, đều có nội dung. Dùng chính `extractDigestPrompt` và `computeFsrsNextReview` của repo.

| Quan sát | Số liệu | Hệ quả |
|---|---|---|
| Bài để ôn | 9 `known`, 12 `learning`, 148 `target`; 0 bài có lịch | Chưa có lịch cũ phải giữ tương thích |
| Đoạn dùng để ôn nhẩm | 162/169 bài lấy mục mở đầu | Cơ chế, ví dụ, giới hạn gần như không bao giờ được hỏi |
| Mục Ví dụ/Áp dụng | 44/145 mục không dùng được: 16 không trích được, 28 đoạn kết thúc bằng dấu `:` | Code và bảng bị lọc bỏ, nên mở đáp án mà không thấy đáp án |
| Mục Cơ chế/So sánh | 16/125 mục không dùng được (9 và 7) | Như trên |
| Bài có ít nhất 3 mặt để hỏi | 137/169 nếu chỉ lấy chữ; 162/169 nếu lấy cả code và bảng | Phải hiện code và bảng ở mặt đáp án |
| Câu hỏi đã duyệt | 9 câu trên 3 bài, cả 9 có `evidence.anchor` và xác định được mục | Ghép câu với mục được, không cần soạn lại |

### So sánh ba cách chọn mục để hỏi

Mô phỏng 20.000 bài, giả định mỗi lần ôn: quên 15%, đoán 20%, nhớ 50%, dễ 15%. Tỉ lệ này là giả định, không phải dữ liệu của Owner.

| Cách | Hỏi lại đúng mục vừa quên | Đã nhớ đúng đủ 4 mục khi tới bậc Vững |
|---|---|---|
| Hiện tại: luôn hỏi mục đầu | Có, nhưng chỉ có một mục | 0% |
| Suy mục từ bậc, không thêm cột | 52% | 84% |
| **Chọn: lưu mục kế tiếp trong một cột** | **100%** | **100%** |

Cách thứ hai từng được đề xuất vì không đổi dữ liệu. Nó sai ở chỗ quên mục Giới hạn thì bài về bậc thấp, và hôm sau lại hỏi Cơ chế.

## 3. Thiết kế

### 3.1 Bốn mặt của một Lesson

| `facet` | Tiêu đề H2 khớp (bỏ dấu, chữ thường) | Câu hỏi nhẩm |
|---|---|---|
| `overview` | tổng quan, bối cảnh, mục tiêu, bản chất, bài toán | {Tên bài}: giải quyết việc gì? |
| `mechanism` | cơ chế, so sánh chi tiết, hoạt động | {Tên bài}: chạy thế nào? |
| `practice` | ví dụ, áp dụng, các bước | {Tên bài}: áp dụng ra sao? |
| `limits` | lưu ý, trade-off, khi nào, kiểm thử, lỗi thường gặp, bẫy | {Tên bài}: khi nào dễ sai? |

- Xét `limits` trước, rồi `practice`, `mechanism`, `overview`, vì một tiêu đề có thể khớp nhiều nhóm.
- Nhiều H2 cùng một mặt: lấy mục đầu có nội dung. Không có nội dung để mở thì bỏ mặt đó khỏi vòng.
- 5 bài không nhận ra mặt nào dùng đường cũ `extractDigestPrompt`, `facet = null`.
- Tên `facet` không trùng từ `_Avoid_` trong glossary. Không dùng `level`, `mastery`, `progress`.

### 3.2 Chọn mặt kế tiếp

Thêm đúng một cột: `RoadmapItem.reviewFacet TEXT NULL`, là mặt sẽ hỏi ở lần sau.

- `null`: hỏi mặt có sẵn đầu tiên theo thứ tự bảng trên.
- Nhớ được (`hard`, `good`, `easy`): chuyển sang mặt có sẵn kế tiếp, hết thì quay vòng.
- Quên (`lapse`): giữ nguyên mặt đó.
- Giá trị lưu không còn trong bài (bài đã sửa): lấy mặt có sẵn kế tiếp, không báo lỗi.

Quiz và nút trong Reader vẫn đổi lịch như cũ và không đụng `reviewFacet`.

### 3.3 Bậc nhớ

Tính lúc hiển thị từ `reviewIntervalDays`, không lưu:

| Bậc | Khoảng cách ôn |
|---|---|
| Chưa ôn | chưa có |
| Mới nhớ | dưới 7 ngày |
| Quen | 7 đến dưới 21 |
| Chắc | 21 đến dưới 60 |
| Vững | từ 60 ngày |

Nhớ đều thì khoảng cách là 3, 8, 23, 66 ngày, mỗi lần ôn lên đúng một bậc. Bậc nói về khoảng cách ôn. Bài vừa được đánh dấu `known` đã có sẵn lịch 3 ngày nên hiện là Mới nhớ dù chưa ôn ở `/digest`.

### 3.4 Chấm điểm

| Tình huống | Owner chạm | `reviewOutcome` |
|---|---|---|
| Câu hỏi, trả lời sai | Bài tiếp | `lapse` |
| Câu hỏi, chọn "Không nhớ" | Bài tiếp | `lapse` |
| Câu hỏi, trả lời đúng | Bài tiếp ("Nhớ" chọn sẵn) | `good` |
| Câu hỏi, đúng nhưng đoán | Đoán, Bài tiếp | `hard` |
| Câu hỏi, đúng và rất dễ | Dễ, Bài tiếp | `easy` |
| Ôn nhẩm | Quên hoặc Nhớ | `lapse` hoặc `good` |
| Để sau | Để sau | không ghi |

Mỗi bài có hai chạm ở đường thường gặp nhất. Không đổi công thức trong `fsrs.ts`.

### 3.5 Ghép câu hỏi với mặt

- Mặt của câu lấy từ H2 chứa `evidence.anchor`; không có anchor thì tìm H2 chứa `evidence.quote`.
- Có câu khớp mặt đang hỏi thì dùng câu. Không có thì ôn nhẩm mặt đó. Không hỏi câu của mặt khác.
- Giữ hợp đồng hiện có (tối đa 3 câu, mỗi loại một câu). Khi soạn mới, ưu tiên Đúng/Sai cho `mechanism`, Tình huống cho `practice`, Chọn một trong hai cho `limits`. Mặt `overview` không cần soạn câu mới; câu đã có thì vẫn dùng.
- Đợt 1 chưa có `reviewFacet` nên tạm để câu đang có quyết định mặt. Từ đợt 2 mặt quyết định câu.
- Bỏ công tắc "Kết hợp / Chỉ ôn nhẩm".

### 3.6 Mặt đáp án có code và bảng

`DigestPrompt` đổi `excerptParagraphs` thành danh sách khối: `text`, `code`, `table`.

- Dữ liệu gửi xuống là chữ thuần và mảng ô. Không gửi HTML, không thêm `dangerouslySetInnerHTML`.
- Giới hạn mỗi mặt: 480 ký tự chữ như hiện tại, một khối code tối đa 15 dòng, một bảng tối đa 5 hàng. Phần bị cắt có link "Xem đủ trong bài" tới đúng anchor.
- Code và bảng cuộn ngang trong khung riêng. `use-digest-swipe.ts` hiện đã bỏ qua `pre`, cần thêm `table`.

## 4. Màn hình

Thiết kế bấm được: canvas Design "CGent: phiên ôn 5 bậc nhớ" (riêng tư của Owner), hàng trên cùng. Bản trong repo cho Executor: `specs/assets/digest-memory-tiers-design.html`. Khung chữ dưới đây chỉ tóm tắt; khi lệch thì theo canvas.

- **Cầu thang 5 bậc** thay hàng số đếm: mỗi bài là một viên trên bậc của nó. Bản lớn ở Hôm nay và Hết lượt, bản thấp luôn hiện khi đang ôn. Trả lời xong viên đổi bậc ngay; `aria-label` đọc số bài từng bậc.
- Viên xám: bài khác. Đậm: bài đang hỏi hoặc sắp ôn. Xanh: vừa nhớ. Nâu cam: vừa quên. Luôn có chữ đi kèm, không chỉ dựa vào màu.
- Nhiều hơn 6 bài một bậc: chỉ vẽ 6 viên, số đếm vẫn ghi đủ.

Dựng bằng token, `<Button>` và `lucide-react` sẵn có. Không gradient, không thêm màu.

```text
HÔM NAY                          SAU KHI TRẢ LỜI ĐÚNG
┌──────────────────────────┐     ┌──────────────────────────┐
│ Hôm nay        Next.js ▾ │     │ 1/3                    ⋯ │
│                          │     │                          │
│ 3 bài cần ôn             │     │ Đúng                     │
│ Khoảng 2 phút            │     │ layout.tsx               │
│                          │     │ Layout được giữ nguyên   │
│ 1 Cấu trúc dự án         │     │ nên sidebar giữ state.   │
│   Cơ chế · quá 2 ngày    │     │ ┌ code ────────────────┐ │
│ 2 Server và Client       │     │ └──────────────────────┘ │
│   Giới hạn · hôm nay     │     │ Mới nhớ → Quen           │
│ 3 Route Groups           │     │ Gặp lại 24/12            │
│   Tổng quan · lần đầu    │     │                          │
│                          │     │ [ Đoán ][ Nhớ ✓ ][ Dễ ]  │
│ Chưa  Mới  Quen Chắc Vững│     │ [       Bài tiếp       ] │
│  4     3    1    1    0  │     └──────────────────────────┘
│ [      Ôn 3 bài        ] │
└──────────────────────────┘     HẾT LƯỢT
                                 ┌──────────────────────────┐
ÔN NHẨM, SAU KHI MỞ              │ 2 bài lên bậc            │
┌──────────────────────────┐     │ 1 bài gặp lại mai        │
│ Khi nào dễ sai?          │     │                          │
│ (đoạn gốc, code, bảng)   │     │ 1 Mới nhớ → Quen   24/12 │
│                          │     │ 2 Quen → Mới nhớ     mai │
│ [  Quên  ][    Nhớ     ] │     │ 3 Chưa ôn → Mới nhớ 19/12│
└──────────────────────────┘     │ [   Ôn lại 1 bài quên  ] │
                                 │        Xong hôm nay      │
                                 └──────────────────────────┘
```

- **Nút nằm ở nửa dưới màn hình**, gồm cả các lựa chọn trả lời. Đề dài thì vùng đề cuộn, nút đứng yên.
- **Khoảnh khắc chính:** nhãn bậc đổi ngay khi chọn đáp án và ngày gặp lại đổi theo Đoán, Nhớ, Dễ. Một chuyển động ngắn bằng `framer-motion`, tắt khi `prefers-reduced-motion`.
- **Ôn lại bài quên** ở cuối lượt: hỏi lại đúng mặt đó, không ghi lịch lần nữa.
- **Không có bài đến hạn:** hiện ngày gặp bài kế tiếp và một bài đang học để đọc tiếp. Không ép ôn sớm.
- **Nhiều bài tồn:** chỉ hiện "Còn N bài", không dùng màu cảnh báo.
- **Dừng giữa chừng:** bài đã qua đã lưu. Bỏ bước chọn 1 hay 3 bài, mỗi lượt tối đa 3, "Ôn tiếp" để thêm lượt.
- **Desktop:** hai cột. Cột trái cố định khoảng 420px giữ cầu thang và danh sách bài; cột phải là câu hỏi, rộng tối đa 600px. Phím `1`–`3` chọn đáp án, `Enter` tiếp, `S` để sau, `Z` hoàn tác. Không bắt phím khi focus ở ô nhập.

## 5. Ghi lịch an toàn

Hai Server Action mới trong `app/digest/actions.ts`, kiểm Owner bằng `getDigestOwnerKey` trước mọi truy vấn.

**`recordDigestReviewAction({ lessonId, facet, outcome, reviewedAt, expected })`**

1. Đọc và ghi trong cùng một transaction.
2. Từ chối nếu bài không còn `known`, hoặc hai mốc thời gian không khớp giá trị client đã thấy. So theo mili giây, không so chuỗi.
3. Tính bằng `computeFsrsNextReview`, ghi `reviewIntervalDays`, `easeScore`, `nextReviewAt`, `statusUpdatedAt`, `reviewFacet`.
4. `reviewedAt` do client tạo một lần và giữ nguyên khi thử lại, được ghi vào `statusUpdatedAt`. DB đã mang đúng mốc này thì lần trước đã ghi xong, trả lịch hiện tại và không ghi nữa.
5. Trả về lịch sau khi ghi. Khi xung đột, trả lịch hiện tại để client hiện "Bài này đã ôn ở nơi khác" và đi tiếp.

Ghi một lần, lúc bấm Bài tiếp, Quên hoặc Nhớ. Nhờ vậy đổi Đoán/Nhớ/Dễ không phát sinh lệnh ghi. `PATCH /items/[id]` với `markReviewed` hiện không có bước so khớp: gửi lại hai lần là giãn lịch hai lần. Không dùng đường đó cho `/digest`.

**`undoDigestReviewAction`** trả lại năm trường cũ, chỉ khi giá trị hiện tại đúng là giá trị `/digest` vừa ghi.

Các điểm phải xử lý cùng lúc:

- **Phiên tự bỏ bài vừa ôn.** `classifyReconcileRow` coi bài có `nextReviewAt` tương lai là "đã ôn nơi khác" và loại khỏi phiên. Chuyển tab rồi quay lại sẽ mất bài khỏi tổng kết. Phải gửi kèm danh sách bài phiên này đã ghi để giữ lại.
- **Lưu phiên v3** thêm kết quả từng bài (outcome, trước, sau). Không lưu nội dung bài. Phiên v2 cũ được bỏ, không chuyển đổi.
- **Mất mạng:** giữ nguyên thẻ và lựa chọn, báo lỗi, cho thử lại. Không chuyển thẻ khi chưa ghi được.
- **Không `revalidatePath`**, tránh tải lại trang giữa phiên. Rời phiên thì tải lại danh sách Hôm nay.
- **Tắt vuốt sau khi mở đáp án**, để không ghi lịch do lỡ tay.
- **Không re-index RAG**, đúng ADR-0025.

## 6. Các đợt

Mỗi đợt là một spec, chạy được riêng.

| Đợt | Nội dung | File chính | Xong khi |
|---|---|---|---|
| **1. Hỏi đúng mục** | Nhận mặt, khối code và bảng, ghép câu với mặt. Chưa ghi lịch. | `digest-content.ts`, `digest-types.ts`, `practice.server.ts`, `use-digest-swipe.ts`, view ôn nhẩm | Chạy lại phép đo mục 2: không còn đáp án kết thúc bằng `:` mà thiếu khối đi kèm; 162 bài có từ 3 mặt |
| **2. Ghi lịch** | ADR, cột `reviewFacet`, hai action, phiên v3, chấm điểm, sửa lỗi bỏ bài vừa ôn | `schema.prisma`, migration `0006`, `actions.ts`, `digest-queries.ts`, `digest-reducer.ts` | Ghi, gửi trùng, xung đột, hoàn tác đều có test trên SQLite |
| **3. Bậc nhớ** | Ba màn ở mục 4, ôn lại bài quên, phím tắt, bỏ hai công tắc | `components/digest/*` | Qua ma trận mục 7 |
| **4. Thêm câu hỏi** | Soạn câu cho 6 bài `known` còn lại, Owner duyệt từng bộ | Dữ liệu, qua `cgent` MCP | Cần sửa lỗi 401 của `cgent` trước |

Thứ tự bắt buộc là 1, 2, 3. Đợt 4 chạy lúc nào cũng được sau đợt 1.

Để sau, khi đã dùng thật ít nhất 30 ngày:

- Gợi ý đọc bài tiên quyết khi quên nhiều lần. Hiện chỉ có 4 liên kết tiên quyết giữa các bài `known`.
- Ôn sớm bài có tin mới mâu thuẫn. Hiện chưa có liên kết `contradicts` nào.
- Giảm mức phạt khi quên. Quên một mặt đang đưa cả bài về 1 ngày, mất khoảng 3 lần ôn để trở lại. Công thức dùng chung với Quiz, nên chỉ đổi khi có dữ liệu thật.

## 7. Nghiệm thu

- [ ] Nhận mặt đúng cho ba khung bài (khái niệm, thực hành, so sánh), bài không có H2, tiêu đề có số thứ tự, H2 trùng mặt, bài sửa làm mất mặt đang chờ.
- [ ] Quên mặt X thì lần sau hỏi X. Nhớ thì sang mặt kế. Hết vòng quay lại đầu.
- [ ] Gửi trùng không giãn lịch hai lần. Ghi thành công nhưng mất phản hồi, thử lại vẫn đúng. Quiz ghi xen giữa thì báo xung đột.
- [ ] Hoàn tác trả đủ năm trường. Hoàn tác bị từ chối nếu lịch đã đổi ở nơi khác.
- [ ] Chuyển tab, khoá màn hình, reload giữa phiên: bài đã ôn vẫn có trong tổng kết, không ghi lại.
- [ ] Ôn lại bài quên không ghi lịch. Để sau không ghi lịch.
- [ ] Visitor gọi action bị từ chối trước khi truy vấn. `reviewFacet` không có trong `full-export`, trang `/p/<token>` hay ngữ cảnh gửi LLM của Abot. `sqlite_adapter.py` đang dùng `SELECT *` nên cần test riêng.
- [ ] 320, 390, 430px và desktop, đề dài, zoom 200%, dark mode, bàn phím, `axe-core`, reduced motion. Cuộn ngang code và bảng không kích hoạt vuốt.
- [ ] Ghi kết quả vào `tests/manual/digest.md`, thêm kịch bản cho phần ghi lịch. **Test thủ công phải dùng SQLite tạm**, vì `.env.local` trỏ vào Turso thật.
- [ ] `verify-ci`, `yarn test:schema-sql --check`, `yarn intel status`, `yarn doctor --since HEAD --check`.

**Đồng bộ cùng commit:** `schema.prisma`, `init-turso.sql`, migration `0006`, fixture schema test của Next.js và Python, `cris-workspace-map.json` (flow `FLOW_DIGEST_ONE_HAND_RECALL`, sửa bất biến "không ghi DB").

**Phát hành:** chạy migration `0006` trên Turso **trước** khi deploy Next.js. Nhiều truy vấn `RoadmapItem` đọc mọi cột, nên deploy trước sẽ làm lỗi cả trang Topic và Lesson chứ không riêng `/digest`. Quay lui bằng bản code cũ, giữ cột lại.

**Impact:** `computeFsrsNextReview` chỉ được gọi từ route `items/[id]` (kiểm bằng tìm kiếm văn bản) và không bị sửa. Index GitNexus đang chậm 34 commit, chưa có các symbol digest. Chạy lại `gitnexus analyze --skip-agents-md` trước đợt 1.

## 8. ADR-0036

Đã ghi: [`docs/adr/0036`](../docs/adr/0036-digest-writes-review-schedule-by-lesson-facet.md). Dưới đây là bản nháp ban đầu.

> **Ghi lịch ôn từ `/digest` và ôn theo mặt của Lesson** · `status: proposed` · mở rộng ADR-0025
>
> ADR-0025 cập nhật lịch qua Quiz với bước `Preview -> ok`. `/digest` là nơi ôn nhanh hằng ngày nhưng không ghi gì, nên ôn xong không đổi lần gặp sau.
>
> **Quyết định**
> - `/digest` được ghi lịch ôn của một Lesson `known` khi Owner tự chấm từng thẻ. Không cần `Preview -> ok`, thay bằng hoàn tác và kiểm tra xung đột.
> - Thêm `RoadmapItem.reviewFacet`, mặt sẽ hỏi lần sau. Trường này Owner-only như ba trường lịch ôn.
> - Lịch vẫn tính cho cả Lesson. Bậc nhớ là nhãn hiển thị tính từ `reviewIntervalDays`, không phải Lesson Status.
>
> **Đã cân nhắc**
> - Suy mặt từ bậc, không thêm cột: chỉ hỏi lại đúng mặt vừa quên khoảng một nửa số lần trong mô phỏng.
> - Lịch riêng cho từng mặt: chính xác hơn, nhưng cần bảng mới và số lượt ôn tăng tới bốn lần.
>
> **Hệ quả:** tự chấm có thể dễ dãi hơn Quiz. Quiz vẫn là cách kiểm tra kỹ.

## 9. Owner đã duyệt (2026-12-16)

1. `/digest` ghi lịch ôn thật và thêm cột `reviewFacet`.
2. Thiết kế trên canvas là bản để viết spec.

## 10. Còn lại

1. Chạy thật trên trình duyệt với SQLite tạm: D11–D14 trong `tests/manual/digest.md`. Lần 2026-12-16 macOS chặn tiến trình xem trước đọc thư mục Desktop.
2. Đã xong 2026-12-17: sao lưu `RoadmapItem`, chạy `0006` trên Turso (`yarn db:migrate --remote --apply`), 169 bài không đổi.
3. Thử trên điện thoại thật.

Khác thiết kế:

- Số ô vẽ ở mỗi bậc giảm dần theo chiều cao bậc (6 xuống 2 ô), vì 6 ô ở bậc cao sẽ tràn khung. Số bài bên dưới luôn là số thật.
- Chuyển động bậc dùng CSS transition, không dùng `framer-motion`.
- Trên máy thấp, nút chính của Hôm nay và Kết quả được ghim ở đáy màn hình.
