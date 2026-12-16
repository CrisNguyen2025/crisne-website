# Digest · Đúng/Sai, Chọn một trong hai và Tình huống

**Đã triển khai 3 đợt trên workspace · 16/12/2026 · nền `0595ec9`**. Đã thử với 9 câu trên 3 Lesson mẫu, SQLite tách biệt. Đã chạy riêng 0005 trên Turso ngày 16/12/2026, kiểm tra lại không còn migration chờ. Owner đã duyệt cả 9 câu. Đã ghi 3 bộ bằng một giao dịch Prisma trên Turso, kiểm tra lại revision 1, nội dung, hash và hàng đợi Digest. Còn thử thiết bị thật. Xem [kết quả kiểm thử](../tests/manual/digest.md) và [phiên một tay](./PLAN-digest-one-hand.md).

### Mở cho dữ liệu thật

1. Turso đã có bảng. Với môi trường khác, rà migration pending trước khi dùng `yarn db:migrate --apply` trên đúng đích. Deploy ứng dụng cùng Prisma Client mới, build lại bằng `yarn mcp:build` và khởi động lại MCP.
2. Đã chọn 3 Lesson chưa đặt lịch có trích đoạn do không có bài đến hạn. Đọc nội dung bằng `cgent_get_lesson`, lấy hash và revision bằng `cgent_get_lesson_practice`. Trình Owner cả lựa chọn sai, lý do và bằng chứng. Chỉ lưu bộ được duyệt bằng `cgent_save_lesson_practice`. Khi xung đột, đọc lại trước khi duyệt.
3. Mở /digest bằng Owner, kiểm tra Kết hợp, Chỉ ôn nhẩm và link về Reader. Nếu chưa có câu phù hợp, vẫn dùng luồng Recall. Không nạp fixture vào dữ liệu thật.

## 1. Một phiên học, ba cách kiểm tra

Giữ đường vào Hôm nay → Bắt đầu → 1 hoặc 3 Lesson → Tổng kết. Mỗi Lesson xuất hiện một lần trong lượt. Một câu hỏi chiếm đúng vị trí của một thẻ Recall. Không tạo thêm hàng đợi, trang con hay bước chọn loại câu bắt buộc.

| Loại | Muốn biết điều gì | Điều kiện biên soạn | Khi nào loại câu |
|---|---|---|---|
| A · Đúng/Sai | Owner có đang hiểu sai một điều cụ thể? | Một mệnh đề, hai nút Đúng và Sai theo thứ tự cố định. Khi sai phải viết lại mệnh đề đúng. | Phủ định kép, hai mệnh đề ghép, phụ thuộc phiên bản chưa nêu |
| B · Chọn một trong hai | Owner phân biệt được hai khái niệm dễ nhầm? | Hai phương án cùng cấp độ, một dấu hiệu đủ để phân biệt. Nêu khi nào phương án còn lại phù hợp. | Hai lựa chọn đồng nghĩa, đều đúng hoặc so sánh hai khái niệm khác cấp |
| C · Tình huống | Owner chọn được giải pháp khi có ràng buộc thực tế? | Tối đa ba câu mô tả mục tiêu, tình trạng và ràng buộc. Ba giải pháp khả thi, một đáp án thỏa đủ điều kiện. | Thiếu dữ kiện quyết định, cần đo thực tế mới kết luận, câu hỏi chỉ đòi nhớ định nghĩa |

### Ba ví dụ để thử nội dung

Các ví dụ dưới đây là dữ liệu minh họa. Khi đưa vào sử dụng phải có đoạn Lesson tương ứng đã đối chiếu.

**A · Vector Embeddings** — “Nhân một vector khác 0 với 2 làm thay đổi cosine similarity của nó với một vector khác 0 giữ nguyên.” Chọn **Sai**. Nhân với hệ số dương chỉ đổi độ dài, hướng vẫn giữ nguyên. Có thể kiểm tra bằng hai vector (1, 0) và (2, 0).

**B · Retrieval** — “Đã có 20 tài liệu ứng viên. Bạn cần chấm lại chính 20 tài liệu này bằng cross-encoder. Chọn Hybrid Search hay Reranking?” Chọn **Reranking**. Dấu hiệu quyết định là tập ứng viên cố định. Hybrid Search kết hợp các cách truy xuất để tìm ứng viên.

**C · Tìm kiếm sản phẩm** — “Người dùng nhập cả mã SKU chính xác lẫn mô tả tự do. Mã trùng phải đứng đầu nếu tồn tại. Hệ thống cũng phải tìm được mô tả đồng nghĩa khi không có mã. Chọn thiết kế nào?”

1. Xếp hạng mọi truy vấn bằng độ tương đồng vector.
2. Ưu tiên SKU khớp chính xác, sau đó tìm theo ngữ nghĩa.
3. Lọc SKU trùng tuyệt đối, không có thì trả danh sách rỗng.

Chọn **2**. Cách 1 thiếu bảo đảm về vị trí SKU. Cách 3 bỏ mất truy vấn mô tả. Sau khi trả lời, chỉ giải thích phương án đã chọn và đáp án đúng. Cho mở rộng “Vì sao các cách khác chưa phù hợp?” khi cần.

## 2. UX một tay

~~~
Hôm nay                        Tất cả Topic ▾
2 đến hạn · 4 chưa có lịch
… danh sách bài đang có …

[ Bắt đầu 3 bài ]               Tùy chỉnh
Kết hợp · Không đổi lịch ôn

                 ↓

Retrieval                           Bài 2/3
Chọn một trong hai

Đã có 20 tài liệu ứng viên.
Bạn cần chấm lại chính 20 tài liệu
bằng cross-encoder. Chọn kỹ thuật nào?

[ Hybrid Search                          ]
[ Reranking                              ]
──────────────────────────────────────────
[ Để sau ]               [ Xem lời giải ]

                 ↓

Bạn chọn Hybrid Search
Đáp án đúng · Reranking

Tập ứng viên đã có sẵn. Bước này
chỉ thay đổi thứ tự của chúng.

[ Xem đoạn gốc ]           [ Mở Lesson ]
──────────────────────────────────────────
[ Hoàn tác ]                 [ Bài tiếp ]
~~~

- Khi có thẻ hợp lệ, mặc định **Kết hợp** cho người chưa đặt tùy chọn. Giữ lựa chọn **Chỉ ôn nhẩm** trong bảng chọn 1/3 bài. Nếu cả lượt chỉ có Recall, dùng đúng giao diện và chữ hiện tại. Không hứa “3 câu” khi có thể xen thẻ nhẩm.
- Header dùng tiêu đề ngữ cảnh ngắn. Nếu tên Lesson, Section hay Topic tiết lộ đáp án, ẩn phần đó tới khi giải thích, kể cả aria-label và link. Ví dụ câu B để “Bài 2/3 · Chọn một trong hai”, tránh hiện “Reranking”.
- A đặt hai nút cạnh nhau ở đáy, B/C xếp nút dọc toàn chiều rộng. Cho xuống dòng, không cắt phương án. Câu hỏi cuộn được, giữ lựa chọn gần ngón cái. Khi màn hình thấp hoặc tăng cỡ chữ, cho cả khối lựa chọn cuộn cùng đề, giữ thanh hành động cuối màn hình trong safe area. Ưu tiên đọc đủ và thấy focus.
- Chạm một phương án để chấm ngay trên thiết bị. Giữ vị trí cuộn ổn định, khóa lựa chọn, hiện “Đúng” hoặc “Chưa đúng”, đáp án, lý do và đường về nguồn. Không đồng hồ đếm ngược, không tự qua bài. Nút tiếp chỉ nhận lần chạm mới. Khi chạm nhầm cho sửa để luyện lại, giữ kết quả lần đầu.
- Theo `docs/design-system.md`, dùng `Button`, `lucide-react`, `bg-card`, `text-foreground`, `border-border`, theme Roadmap và layout flashcard hiện có. Không ngoại lệ mới. Vùng chạm mục tiêu ≥44 CSS px, phân biệt đáp án bằng chữ và biểu tượng, tôn trọng reduced motion. Không thêm launcher Cbot lên trang.

### Hành vi chính xác theo trạng thái

| Trạng thái | Chạm | Vuốt trái | Vuốt phải hoặc nút chính |
|---|---|---|---|
| Recall | Giữ thao tác lật | Để sau | Mở đoạn gốc, sau đó đi tiếp |
| A/B/C chưa chọn | Chỉ nút đáp án mới chấm. Chạm nền không lật | Để sau, chưa tính kết quả | Xem lời giải, ghi riêng “Đã xem đáp án” |
| Đã chấm hoặc đã xem | Có thể mở đoạn gốc, sửa để luyện | Tắt, bỏ nhãn Để sau | Bài tiếp hoặc Hoàn tất lượt |
| Bảng tùy chọn, đang tải hoặc đang đổi bài | Chỉ nhận điều khiển phù hợp | Tắt | Tắt |

Giữ một lần nhả tay cho một hành động. Không bắt vuốt từ nút, link, đoạn đang chọn, vùng code và hai mép hệ điều hành. Cuộn dọc, pinch zoom và vuốt hủy không tạo câu trả lời. Không gán trái/phải thành Đúng/Sai. Trên desktop, Tab tới từng nút, Enter/Space kích hoạt nút có focus. Chặn phím tắt toàn trang khi điều khiển con đang xử lý. Thông báo kết quả một lần bằng live region và chuyển focus hợp lý sau đổi bài.

## 3. Trạng thái, tính điểm và gián đoạn

Giữ `queueIds` theo Lesson và `previousIds` qua các lượt. Khi bắt đầu, chốt một thẻ cho mỗi Lesson. Mỗi thẻ mang ID câu, revision, loại và thứ tự ID lựa chọn. Sử dụng ID ổn định kể cả khi hai Lesson trùng tên.

1. Xếp Lesson theo lịch hiện tại, giữ Topic và giới hạn 1/3. Chỉ thay mặt thẻ khi Lesson đã đủ điều kiện Recall và có câu khớp nguồn. Không đổi thứ tự Lesson để ép đủ ba loại.
2. Khi có nhiều câu trong một Lesson, chọn loại chưa dùng trong lượt, ưu tiên A → B → C. Xoay loại ưu tiên đầu tiên theo ngày ở Việt Nam (UTC+7) để lượt một bài không luôn là A. B/C hoán vị một lần bằng crypto.getRandomValues, giữ thứ tự sau reload. A cố định.
3. Thêm sự kiện chọn đáp án và xem lời giải, tách khỏi `reveal` của Recall. Chấp nhận sự kiện đúng ID hiện tại, đúng revision, chỉ khi đang chờ. Chặn double tap, click sau kéo và sự kiện cũ của thẻ trước. Chỉ ghi kết quả đầu tiên một lần theo Lesson và câu trong phiên. Mở lời giải trước rồi thử lại chỉ là luyện tập.
4. Hoàn tác sau chuyển bài khôi phục đúng mặt và lựa chọn. Hoàn tác để sau trả về câu chưa chọn. Xem lại danh sách để sau không đưa bài đã xử lý quay lại “Mở lượt mới”. Không xóa khả năng hoàn tác khi app trở lại foreground mà dữ liệu không đổi.
5. Tổng kết tính từ kết quả theo ID. Ví dụ ba thẻ gồm một câu đúng, một xem lời giải, một nhẩm thì ghi “Đúng 1/1 câu đã trả lời · Xem lời giải 1 · Nhẩm 1”. Nếu chưa trả lời câu nào, ẩn tỷ lệ. Đếm Để sau riêng. “Đã xem” không đồng nghĩa “Đã nắm”. Không tạo `quiz_completed`, không cập nhật Lesson Status, FSRS hay Quiz Gaps.
6. Nâng dữ liệu sessionStorage lên v2. Đọc v1 như phiên Recall thuần. Lưu ID, revision, thứ tự lựa chọn, trạng thái và ID đã chọn, không lưu văn bản, đáp án chuẩn hay đoạn nguồn. Giữ ranh giới Owner, Topic, ngày và fallback RAM. Reconcile trước khi hiển thị lại. Khi revision thay đổi, hủy câu cũ khỏi mẫu tính điểm, thay bằng Recall và thông báo lý do. Nếu Lesson không còn hợp lệ, loại khỏi cả lượt và nguồn cấp lượt sau. Không mở lại khi refresh lỗi.

## 4. Nguồn câu hỏi và cách phát hành

**Biên soạn trước bằng Coding Agent.** Pha thử dùng fixture cục bộ trong test, không nhúng nội dung cá nhân vào repo public. Khi mở cho dữ liệu thật, dùng bộ câu riêng theo Lesson, do Owner duyệt. Không đưa đáp án vào HTML của Lesson, index RAG, Publication hoặc bản xuất công khai. Không gọi LLM khi mở trang, chạm chọn hoặc vuốt.

### Hợp đồng dữ liệu

| Trường | Quy tắc |
|---|---|
| Bộ câu | `lessonId`, `sourceHash`, `revision`, `schemaVersion`, danh sách câu. Tối đa một câu mỗi loại trong bản đầu. |
| Câu | `id`, `kind` thuộc `true_false`, `comparison`, `scenario`, `prompt`, `options`, `correctOptionId`, `explanation`, `evidence`. |
| Lựa chọn | ID duy nhất trong câu, text thuần, lý do riêng khi chọn sai. A dùng hai ID cố định true/false, B hai lựa chọn, C ba. |
| Bằng chứng | Đoạn trích ngắn đối chiếu được trong Lesson, heading hoặc anchor khi tồn tại. Bản đầu chỉ lấy nguồn từ cùng Lesson. Nếu không đủ bằng chứng, bỏ câu. |

- Tạo hash từ tiêu đề và nội dung Lesson chuẩn hóa ở server. Cùng một hàm dùng cho đọc, duyệt và ghi. Đổi status, lịch ôn hoặc timestamp không làm hết hạn câu. Đổi nội dung thì hạ về Recall, kể cả trong lúc resume. Kiểm tra anchor trước khi dẫn tới mục, thiếu thì mở đúng Lesson.
- Kiểm tra schema bằng Zod. Loại câu có lựa chọn trùng sau chuẩn hóa, ID đáp án không tồn tại, HTML, nguồn không khớp hoặc giải thích rỗng. Kiểm tra ngữ nghĩa do người biên soạn và Owner thực hiện. Câu có nhiều đáp án hợp lý phải sửa hoặc loại. Phân biệt nguồn trùng khớp với tính đúng của suy luận.
- Đích lưu là bảng `LessonPracticeSet` riêng, một hàng cho mỗi Lesson, FK xóa theo Lesson, chứa hash, revision và payload JSON đã kiểm tra. Không thêm bảng lịch sử trả lời trong đợt này.
- Coding Agent đọc bằng `cgent_get_lesson`, soạn bản đề xuất A/B/C, trình Owner xem nguồn và lời giải. Sau duyệt, công cụ MCP `cgent_save_lesson_practice` gọi Gateway Owner-only. Kiểm tra hash và revision kỳ vọng trong cùng giao dịch, từ chối bản cũ, gửi lại cùng payload không tăng revision. Không sửa nội dung Lesson, không kích hoạt reindex. Tách biệt với `cgent_save_lesson` để lưu bài vẫn hoạt động khi chưa có câu.
- Server Component và Server Action kiểm Owner trước truy vấn. Dùng một truy vấn theo nhóm ID trong cửa sổ tối đa 24 Lesson, không truy vấn từng thẻ. Chỉ trả câu được chọn và dữ liệu chấm cho Owner. Chấm tại client phù hợp tự học, Owner có thể xem đáp án trong payload. Nếu cần đánh giá chính thức, phải thiết kế lại cách chấm.
- Giữ số liệu toàn Topic, giới hạn loại trừ 500 ID và phân trang đã có. Thiếu bảng trong khi deploy, lỗi đọc bộ câu hoặc câu hết hạn thì dùng Recall nếu nguồn bài còn hợp lệ. Lỗi quyền, lỗi đọc chính Lesson hay xác minh phiên thất bại phải dừng, không dùng dữ liệu cũ.

## 5. Các bước triển khai

| Đợt | Phạm vi có thể giao | Điều kiện kết thúc |
|---|---|---|
| 1 · Mẫu tương tác | 9 câu thử, 3 mỗi loại. Hợp đồng discriminated union, component câu hỏi thuần, reducer và test. Chưa bật dữ liệu thật. | Owner thử một tay không cần gõ, hiểu xem lời giải khác trả lời. Loại hết câu mơ hồ trước khi chốt bảng. |
| 2 · Nguồn dữ liệu | Chốt storage, triển khai migration nếu chọn bảng riêng, validator, Gateway và MCP. Thử trên 3 Lesson có đoạn nguồn rõ ràng. | Câu được duyệt đọc được theo lô. Sửa nội dung làm câu cũ tự ẩn. Thay lịch ôn không làm câu biến mất. |
| 3 · Tích hợp | Nối phiên Kết hợp, điều khiển, tổng kết, lưu v2, quay lại Reader, thử trên thiết bị thật và cập nhật hướng dẫn. | Qua ma trận dưới, không mất đường Recall cũ, không phát sinh lần gọi LLM hay ghi tiến độ từ Digest. |

**Vị trí code.** `app/digest/{page.tsx,actions.ts,auth.ts}` kiểm quyền. `lib/roadmap/digest-{types,queries,reducer,content}.ts` quản lý dữ liệu và trạng thái. `components/digest/{DigestWorkspace,DigestSessionView,DigestSummaryView,DigestTodayView,DigestSheets}.tsx` điều phối UX. Kiểm tra `hooks/use-digest-swipe.ts` và `hooks/use-digest-session-storage.ts`. Tách component hiển thị câu khỏi Recall. Giữ `/quiz` trong Reader, `/digest` của Cbot và luồng News nguyên vẹn.

**Phối hợp repo.** Theo ADR-0010, 0025, 0030, 0031. Đối chiếu `FLOW_DIGEST_ONE_HAND_RECALL`, `FLOW_ABOT_ACTIVE_RECALL_QUIZ`, `FLOW_CGENT_STDIO_MCP`. Trước khi sửa symbol chạy impact theo AGENTS.md. Rà diff đang mở ở `packages/cgent-mcp/src/editorial-contract.ts` và `markdown.ts`, tránh ghi đè. Đồng bộ map và test cùng code. Khi cần đổi quyết định ADR, xin ý kiến Owner trước. Không sửa glossary hay ADR trong đợt plan.

## 6. Ma trận nghiệm thu

Ngày 16/12/2026, Vitest đạt 1.878, bỏ qua 8. Pytest đạt 1.407 với một cảnh báo, eval validate đạt 507 mẫu. MCP build, TypeScript, ESLint, schema, agent sync, intel và doctor đều đạt. Chrome đạt D8–D9, Vitest đạt D10. Các nhóm dưới chỉ đánh dấu hoàn tất khi đủ mọi trường hợp, bao gồm thiết bị thật khi có yêu cầu.

- [ ] A đúng và sai, B hai lựa chọn gần nghĩa, C ba lựa chọn dài. Đáp án ở mọi vị trí. Lựa chọn trùng, thiếu nguồn, sai revision bị loại. Không lộ đáp án qua tiêu đề trước khi chọn.
- [ ] Chạy 3 thẻ A/B/C, 1 thẻ, lượt trộn Recall, toàn Recall, toàn để sau. Sai rồi sửa, xem trước rồi trả lời, Undo ở thẻ cuối, reload sau chọn. Tổng đúng cả khi không có câu tính điểm.
- [ ] Hai lượt 3+3 không lặp. Trang đầu 24 bài không có trích đoạn vẫn đi tiếp được. Xóa một hoặc tất cả bài, đổi Owner, đổi Topic, chuyển ngày, khóa màn hình, quay từ Reader, mất mạng và storage bị chặn. Không chấm lại hay mở bài đã xóa.
- [ ] Cuộn đề dài, kéo ngược, đa chạm, mép Back, thả trên nút khác, giữ tay trái và phải. Thử 320/390/430 CSS px, ngang, zoom 200%, dark mode, reduced motion, VoiceOver/TalkBack và bàn phím. Không để CTA che lựa chọn. Theo `tests/manual/README.md`, ghi kết quả ở `tests/manual/digest.md`.
- [ ] Visitor và Publication không có đề hoặc đáp án. Không có raw text trong sessionStorage. Test truy vấn theo lô, không có mutation lúc luyện, không có gọi LLM. Test conflict khi lưu từ hai bản nháp.
- [x] Chạy verify-ci theo diff, gồm `yarn tsc --noEmit -p .`, ESLint file đổi, `yarn test`, `yarn intel status`, `yarn doctor --since HEAD --check`. Khi đổi MCP chạy `yarn mcp:build`. Nếu đổi schema đồng bộ fixture và chạy `yarn test:schema-sql --check`.

**Phát hành và quay lui.** Nếu chọn bảng riêng, đồng bộ Prisma, SQL khởi tạo và migration mới trong `prisma/migrations-turso/`. Kiểm tra `yarn db:migrate:status` trước và sau migration theo môi trường. Phát hành Gateway và web tương thích Recall trước khi nâng MCP. Chỉ bật Kết hợp khi đã có câu được duyệt. Nếu gặp lỗi, dừng đọc bộ câu và giữ Recall, không xóa dữ liệu. Thử thật trên vài Lesson trước khi mở rộng kho. Hoãn bảng xếp hạng, streak, lịch sử dài hạn, phân tích điểm yếu và mọi thay đổi FSRS.
