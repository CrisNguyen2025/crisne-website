# News Item sau khi xử lý · Lưu trữ và Đã bỏ qua

- **Trạng thái** `IMPLEMENTED` · 2026-12-15 · working tree từ `0fad22b`. Chờ migration, deploy và kiểm chứng trên môi trường thật.
- **Kết luận** Cải thiện vòng đời hiện có. Owner cần hoàn tác đúng, tìm lại nguồn đã dùng trong Lesson, cứu bài trước khi xoá và giảm tin ít giá trị.
- **Phạm vi** `knowledge-acquisition`, `roadmap-learning`, `roadmap-assistant-abot`. Kế thừa [Process tuần](PLAN-news-weekly-process.md), [Knowledge Acquisition](PLAN-knowledge-acquisition.md), [Glossary](../GLOSSARY.md) và [design system](../docs/design-system.md).
- **Phạm vi đã kiểm tra** xem [kết quả Chrome](../tests/manual/news-inbox.md) và [test API](../tests/route/news-lifecycle-route.test.ts). Các ô P1–P4 đánh dấu phần code đã triển khai. Các bước vận hành và kiểm chứng còn mở nằm tại mục 7.

### Điều kiện phát hành

1. Sao lưu DB đích và kiểm tra schema. Trên DB cũ chạy [0004_news_lifecycle.sql](../prisma/migrations-turso/0004_news_lifecycle.sql) **một lần trước khi phát hành Next.js**. SQL thêm cột, bảng và index, chuẩn hoá dữ liệu dismissed cũ và tính hạn ban đầu. Không chạy lại nếu đã dùng schema mới. Migration đã thử trên SQLite từ fixture cũ, chưa áp dụng Turso. Không sửa `prisma/dev.db` được track.
2. Generate Prisma Client, khởi động lại tiến trình Next.js. Cả bốn phase đi cùng một bản phát hành vì Undo và kiểm tra phiên bản P1 cũng dùng schema mới. Không cần thay đổi biến môi trường, giao thức Python hoặc cấu hình worker.
3. Kiểm tra các trường hợp liên kết chia sẻ, Provenance, tìm kiếm và trả lời có dẫn nguồn bằng dữ liệu Owner. Quan sát một lượt cron theo lịch, xác nhận các hạn đã gia hạn được tôn trọng.

### Các lựa chọn khi triển khai

- Undo dùng ID ngẫu nhiên có hạn 60 giây phía server và nút trên toast. Chỉ phục hồi khi phiên bản còn đúng. Giữ hoặc thu hồi Publication theo lựa chọn Owner. Không phục hồi token đã thu hồi.
- Lọc theo ngày Việt Nam. Bài ghim đứng trước, sau đó theo ngày lưu trữ. Gợi ý bài cùng sự kiện dựa trên các bài đã tải. Nhắc đọc nằm ở bộ lọc Đến hạn đọc.
- Chọn tối đa 50 bài mỗi lô, 20 nguồn khi xử lý Lesson và 5 bài cho mỗi câu hỏi Cbot. Owner chọn bài sau khi lọc. Cbot dùng tóm tắt đánh số, không nhận Gmail hoặc personalNote của bài Archive. Test dùng phản hồi giả lập để kiểm tra gateway, chưa đánh giá chất lượng câu trả lời thật.
- Thống kê bắt đầu từ lần triển khai, không suy diễn lý do từ tin cũ. Cửa sổ 30 ngày, ít nhất 20 quyết định và tỷ lệ bỏ qua từ 80%. Tạm ngưng quét chung 7 ngày. Chặn URL chỉ áp dụng cho cron.
- Bước khởi tạo Vitest tạo file SQLite rỗng trước khi Prisma đồng bộ schema để tránh lỗi mở file SQLite tương đối trên macOS.

## 1. Thứ tự và phạm vi bàn giao

| Đợt | Phụ thuộc | Giá trị Owner nhận được | Dữ liệu |
|---|---|---|---|
| P1 · Nhất quán | Hiện trạng | Hoàn tác đúng, không vô tình đổi hạn xoá hay chia sẻ lại | Phiên bản và bản ghi hoàn tác |
| P2 · Lưu trữ | P1 | Tìm bài chưa vào Lesson, đọc và dùng lại nguồn | Truy vấn Provenance, không thêm trạng thái |
| P3 · Đã bỏ qua | P1, dùng lại thao tác Archive của P2 | Cứu bài, gia hạn, dọn có kiểm soát | Mốc hết hạn bổ sung cho bài được gia hạn |
| P4 · Gợi ý và tra cứu | P2 cho Cbot, P3 cho feedback và nguồn | Hỏi trên kho đã chọn, giảm tin lặp theo quyết định Owner | Dữ liệu phụ có thời hạn, tách từng phần |

Thứ tự kiểm tra sau khi triển khai là P1 → P2 → P3 → P4.

## 2. Hợp đồng chung

| Đích | Điều kiện sau khi ghi | Hành vi |
|---|---|---|
| Chờ xử lý | chưa lưu, chưa dismiss, không có `archivedAt` | Giữ trạng thái đọc, không tự đánh dấu chưa đọc |
| Đã lưu | đã lưu, chưa dismiss, không có `archivedAt` | Có thể xử lý tiếp, giữ tóm tắt rút gọn nếu có |
| Lưu trữ | đã lưu, chưa dismiss, có `archivedAt` | Sắp theo ngày lưu trữ, giữ nguồn và Provenance |
| Đã bỏ qua | `reviewStatus=dismissed`, bỏ lưu, xoá mốc archive | Lần đầu đặt `dismissedAt`, lặp lại giữ nguyên hạn |

- Ra khỏi Đã bỏ qua thì xoá mốc dismiss và hạn gia hạn. Khôi phục chủ động dùng `published` theo luồng Lưu hiện có. Hoàn tác tức thời phục hồi chính xác trạng thái cũ kể cả `draft`. `published` không tự tạo Publication.
- Giữ riêng `readState`, `ingestStatus`, tag, ghi chú và nội dung. Giữ nghĩa bộ lọc Unread hiện có, ghi rõ trong test rằng bài đã lưu trữ vẫn có thể chưa đọc. Bộ đếm các view chính không được cộng trùng.
- Dùng chung quy tắc phía server cho PATCH, bulk, archive, process-batch và đường ghi MCP tương ứng. Kiểm tra phiên bản khi ghi từ nhiều tab. Thao tác cũ bị từ chối thì tải lại dữ liệu và báo số bài bị bỏ qua.
- Chỉ Owner đọc và ghi dữ liệu riêng. Giữ ADR-0016, 0017, 0022, 0029, 0031, 0034. Không chuyển xử lý giao diện sang worker. Không đưa kho News, feedback hoặc Provenance vào index chung, Publication hay ngữ cảnh Visitor.

## 3. P1 · Nhất quán và hoàn tác

Điểm sửa chính gồm [queries](../lib/news/queries.ts), [schemas](../lib/news/schemas.ts), [feed](../components/news/NewsFeedClient.tsx), NewsCard, NewsCompactCard, NewsDecisionBar, NewsReaderPanel, hooks shortcut và [Publication](../lib/publication/news-item-adapter.ts).

- [x] **1.1** Đã bổ sung test hồi quy cho hành vi cũ. Từ Archived, thao tác nhanh trên thẻ trước đây bỏ lưu về Inbox, reader đưa về Saved. Undo cũ chỉ giữ `isSaved` và `reviewStatus`. Bulk dismiss cũ ghi đè thời gian. Kiểm tra thêm IDE stage khi bỏ lưu, dismiss hoặc archive qua từng đường ghi.
- [x] **1.2** Thống nhất nhãn và đích cho thẻ, reader, phím S, mobile và bulk. Archived → Đưa lại Đã lưu, Dismissed → Lưu, Saved → Bỏ lưu. Không đổi thao tác vuốt nếu đang điều hướng. Dismiss lặp là no-op. Chuẩn hoá tổ hợp cờ mâu thuẫn và xoá IDE stage khi ra khỏi hàng chờ IDE.
- [x] **1.3** Hoàn tác cho lưu, bỏ lưu và bỏ qua từ card, reader, swipe, phím tắt và nhóm. Server trả dữ liệu phục hồi có xác thực, giới hạn thời gian và phiên bản sau ghi. Phục hồi cả mốc archive, dismiss, hạn và IDE stage trước đó. Không cho client tự đặt timestamp tuỳ ý. Đồng bộ danh sách, selection, bộ đếm và cache khi lỗi. Không Undo xoá vĩnh viễn.
- [x] **1.4** Giữ 404 khi dismissed. Nếu có Publication còn hiệu lực, hiển thị cảnh báo trước khi khôi phục rằng link cũ có thể đọc lại được. Cho Owner chọn thu hồi trước khi khôi phục hoặc giữ link. Áp dụng cả bulk, chặn khôi phục nếu đã chọn thu hồi mà thu hồi lỗi. Undo không hồi sinh token đã thu hồi.

**Đạt khi** Archived → Dismiss → Undo về đúng ngày và thứ tự cũ sau reload. Dismiss hai lần qua PATCH và bulk giữ cùng hạn. Tab cũ không ghi đè tab mới. Test link còn hạn, đã thu hồi và bài không đủ điều kiện. Không lộ token qua MCP.

## 4. P2 · Khai thác Lưu trữ

Điểm sửa gồm truy vấn feed, [reader](../components/news/NewsReaderPanel.tsx), [ProcessNewsSheet](../components/news/ProcessNewsSheet.tsx), [archive](../app/api/news/archive/route.ts) và [process-batch](../app/api/news/process-batch/route.ts).

- [x] **2.1** Thêm lọc Tất cả / Đã vào Lesson / Chưa vào Lesson dựa trên Provenance còn liên kết Lesson. Tính trước phân trang, kết hợp tìm kiếm, nguồn, tag và khoảng ngày archive. Đếm Lesson khác nhau và số statement riêng theo Lesson. Tải theo lô, tránh truy vấn từng thẻ. Khi Lesson cuối mất liên kết, chuyển nhóm theo dữ liệu thực.
- [x] **2.2** Card hiển thị số Lesson. Reader mở được toàn bộ liên kết và số statement, đổi giữa TL;DR gốc và bản rút gọn. Sửa riêng `compactSummary` tối đa 320 ký tự qua PATCH, xoá để dùng TL;DR. Giữ nguyên ngày archive và nội dung Publication.
- [x] **2.3** Thêm Đưa vào Lesson cho một hoặc nhiều bài archived đã `ready`. Mở thẳng lựa chọn Lesson, xem trước nguồn và cảnh báo nội dung đã dùng. Tách điều kiện chọn khỏi danh sách Saved của Process tuần. Hỗ trợ luồng web 0 LLM và chép lệnh CGent hiện có. Không bỏ archive trước khi xác nhận. Huỷ, lỗi và gửi lại không tạo Lesson hoặc Provenance trùng. Giữ ngày archive cũ với bài đã lưu trữ.
- [x] **2.4** Khôi phục nhiều bài về Saved bằng thao tác unarchive rõ ràng. Bulk save hiện giữ `archivedAt`, cần phân biệt hai thao tác. Giới hạn 50 ID mỗi request, báo số thành công và bỏ qua. Giữ truy cập bài gốc, Hỏi Cbot, Publication, Bỏ qua và Xoá trong menu.

**Đạt khi** với bài có 0, 1 và 2 Lesson, số lượng và liên kết đúng cả khi một Lesson có nhiều statement. Bộ lọc giữ đúng qua phân trang và reload. Bài partial/failed đọc được theo khả năng hiện có nhưng không được chốt Lesson. Ghi Lesson thành công mới gọi hook đồng bộ RAG hiện có.

## 5. P3 · Khôi phục và dọn Đã bỏ qua

Điểm sửa gồm NewsBulkActionBar, feed, reader, API item/bulk, [purge](../lib/news/purge.ts), [cron](../app/api/news/cron/route.ts), ingest và schema.

- [x] **3.1** Giữ Lưu là thao tác nhanh. Menu Khôi phục cho phép chọn Chờ xử lý, Đã lưu hoặc Lưu trữ, kể cả chọn nhiều. Chuyển thẳng Dismissed → Archived trong một transaction vì API archive hiện từ chối bài dismissed. Dùng lại quy tắc tạo tóm tắt, không tạo Lesson. Áp dụng cảnh báo Publication của P1.
- [x] **3.2** Thêm Sắp xoá trong 72 giờ, gồm cả bài quá hạn chưa được cron dọn. Sắp hạn gần nhất trước, hiện ngày giờ địa phương. Dùng cùng công thức ở server, UI và cron. Mặc định lấy `dismissedAt` hoặc `updatedAt` của dữ liệu cũ cộng 14 ngày. Cố định mốc cũ trước khi sửa metadata để tránh trượt hạn.
- [x] **3.3** Gia hạn chủ động thêm 14 ngày từ thời điểm muộn hơn giữa hạn hiện có và hiện tại. Đề xuất trường nullable `purgeAfter` làm hạn ghi đè, không đổi ngày dismiss gốc. Chống nhấn lặp bằng kiểm tra phiên bản. Triển khai cron hiểu hạn mới trước khi bật nút.
- [x] **3.4** Tách Xoá đã chọn, Xoá theo bộ lọc và Dọn tất cả. Preview chính xác số lượng toàn bộ kết quả, số bài có Publication hoặc Provenance, nêu rõ không hoàn tác. Xác nhận gắn với tập ID và phiên bản tại lúc preview. Xử lý theo lô tối đa 50 ID cho bulk, không dùng danh sách trang hiện tại làm toàn bộ kết quả. Báo tiến độ, lỗi từng lô, cho thử lại phần lỗi.
- [x] **3.5** Dùng chung chính sách dọn snapshot và giữ nguồn đã gắn Provenance cho xoá đơn, bulk và cron. Kiểm tra lại trạng thái, phiên bản và hạn ngay trong transaction trước khi xoá. Chỉ dọn snapshot và tạo tombstone cho ID thật sự đã xoá. Giữ cron tối đa 500 bài/lượt và tombstone 90 ngày cho origin cron khi purge. Xoá tay không tự tạo chặn dài hạn. Không xoá Lesson.

**Đạt khi** test đồng hồ giả tại 72 giờ, đúng 14 ngày, sau gia hạn và hết 90 ngày. Bộ 51 bài qua hai lô, 501 bài qua hai lượt cron. Bài mới sau preview, vừa khôi phục hoặc vừa gia hạn không bị xoá nhầm. Xác minh snapshot có và không có Provenance, chỉ mục tìm kiếm và lỗi giữa các lô.

## 6. P4 · Dùng lại kiến thức và cải thiện nguồn tin

Tách bốn phần có thể bật riêng. Dùng [ADR-0031](../docs/adr/0031-agent-cqrs-readonly-cbot-and-mcp-write-plane.md) cho ranh giới đọc và ghi. Bắt đầu với lựa chọn rõ ràng của Owner để đánh giá độ hữu ích trước khi mở rộng truy vấn.

- [x] **4.1 · Tra cứu Archive.** Từ danh sách P2, chọn bài hoặc kết quả theo bộ lọc tháng, nguồn, Lesson rồi Hỏi Cbot. Gateway xác thực Owner, kiểm tra lại ID và loại bài đã rời Archive ở mỗi lượt. Giới hạn số nguồn và dung lượng theo ngân sách context hiện có, báo số bài thực dùng và cho thu hẹp nếu vượt giới hạn. Chỉ gửi tiêu đề, tóm tắt và đoạn cần thiết. Tôn trọng giới hạn riêng của Gmail, không gửi ghi chú, token hay snapshot thô. Trả lời có dẫn nguồn mở về bài, nói rõ khi thiếu căn cứ. So sánh với Lesson theo ý mới, trùng, có thể mâu thuẫn. Không tự lập KnowledgeRelation. Muốn ghi thì chuyển lựa chọn cho Owner qua P2 hoặc Coding Agent qua MCP. Cbot chỉ đọc.
- [x] **4.2 · Lý do và chất lượng nguồn.** Sau dismiss, menu tuỳ chọn gồm Đã biết, Trùng, Không quan tâm, Nguồn kém chất lượng, Không liên quan, Lỗi thời. Không cản thao tác vuốt. Ghi quyết định cuối theo từng News Item và nguồn trong 30 ngày, chỉ giữ ID nội bộ, thời điểm, nhóm quyết định và mã lý do. Không ghi nội dung hoặc URL. Cập nhật cùng giao dịch, Undo hoặc restore sửa lại quyết định, retry không đếm đôi. Giữ thống kê qua purge bằng bản ghi độc lập có hạn, tự dọn khi hết 30 ngày. Đây là số liệu phân loại tin, tách khỏi đánh giá câu trả lời Cbot trên Langfuse.
- [x] **4.3 · Hành động với nguồn.** Tỷ lệ bỏ qua = số bài dismissed / số bài có quyết định cuối là Saved, Archived hoặc Dismissed trong 30 ngày. Loại Inbox và bài không có nguồn, không tính lại khi Saved → Archived. Đề xuất chỉ gợi ý khi có ít nhất 20 bài và tỷ lệ ≥80%. Hiển thị mẫu số và lý do, tách Đã biết khỏi đánh giá chất lượng. Owner chọn giữ nguyên, giảm tần suất theo các mức 1/3/7 ngày hoặc tạm ngưng đến ngày cụ thể. Ưu tiên trạng thái tắt thủ công khi hết hạn tạm ngưng. Cho phép chặn và gỡ chặn từng canonical URL khỏi cron, độc lập tombstone 90 ngày. Vẫn cho nhập tay. Mở rộng thao tác Bỏ qua cùng sự kiện hiện có thành preview bỏ chọn từng bài, dùng cluster hiện có cho Tìm bài tương tự, không tự dismiss theo độ giống.
- [x] **4.4 · Ghim và nhắc đọc.** Cho ghim, bỏ ghim và hẹn 7/30/90 ngày trong Archive. Hiển thị Đến hạn ngay trong News, cho dời hoặc kết thúc, không tự chuyển về Inbox. Huỷ lịch khi rời Archive, phục hồi khi Undo hợp lệ. Không gửi email hoặc push. Chỉ thêm trường phụ sau khi kiểm tra khả năng dùng lại dữ liệu nhắc đọc hiện có.

**Đạt khi** câu hỏi “Tháng này bài nào bổ sung cho Lesson X?” dẫn đúng nguồn trong tập đã chọn. Thử nguồn rỗng, quá giới hạn, vừa bị dismiss, Cbot gián đoạn và Visitor. Không phát sinh ghi Lesson từ chat. Với 16/20 bài bỏ qua, hiển thị đúng đề xuất, 15/20 hoặc 16/19 chưa gợi ý. Kiểm tra Undo, purge ngày 14, hết cửa sổ 30 ngày, gỡ chặn URL, tự hết tạm ngưng, và huỷ nhắc. Không suy diễn chất lượng nguồn từ duy nhất tỷ lệ bỏ qua.

## 7. Kiểm tra và phát hành

**Tiền kiểm ngày 2026-12-15.** `yarn intel how-to-sync` không phát hiện từ khoá vi phạm. `yarn doctor --scope ui,next,worker,rag` tại `0fad22b` có 0 bug, 0 risk, 181 nit. Hai nit mới so với baseline là export chưa dùng ở `lib/news/content-type.ts:15` và `lib/provenance/schemas.ts:116`. Giữ ngoài phạm vi, không cập nhật baseline trong plan. Các tình huống P1 là kết quả đọc code, cần test tái hiện.

| Phase | Luồng cần đối chiếu | Kiểm tra trọng tâm |
|---|---|---|
| P1 | `FLOW_NEWS_FEED_BROWSE_AND_STATE`, `FLOW_PUBLICATION_LINK`, `FLOW_GLOBAL_SEARCH_CMD_K` | news-item-patch-route, news-bulk-route, news-feed-ui, news-decision-bar-shortcut, mobile swipe, publication-route, global-search |
| P2 | `FLOW_NEWS_ADD_TO_LESSON`, feed | news-feed-query, news-process-sheet, news-process-batch, provenance-snapshot, hợp đồng MCP |
| P3 | `FLOW_NEWS_RSS_CRON_SYNC`, `FLOW_NEWS_INGEST_PIPELINE`, feed | news-sources-cron-route, purge, bulk, ingest, snapshot, kiểm tra transaction cạnh tranh |
| P4 | `FLOW_ABOT_CHAT_QUERY`, RSS, feed, Lesson | test quyền truy cập, context, citation, eval tiếng Việt, quyết định nguồn và lịch nhắc |

- [x] **Trước code từng đợt** chạy lại doctor theo scope, trace luồng, impact từng symbol theo AGENTS.md, báo callers, luồng và mức rủi ro trước khi sửa. Đối với FastAPI và proxy dùng `yarn intel trace FLOW_ABOT_CHAT_QUERY`. Chốt hợp đồng DTO, quyền Owner và trường hợp lỗi trước UI.
- [x] **Trong cùng thay đổi** đồng bộ Zod, service, UI, API và test. Nếu đổi contract chat, đồng bộ Pydantic, proxy, eval và Langfuse đã lọc dữ liệu riêng. Đồng bộ tài liệu MCP khi đổi action dùng chung. Cập nhật map và `docs/code-intel/CRIS_WORKSPACE_MAP.md` theo luồng thực tế, kiểm tra `yarn intel status`. Chạy `verify-ci` theo file thay đổi và `yarn doctor --since HEAD --check`.
- [ ] **Dữ liệu** P1–4 dùng chung migration cộng thêm tương thích SQLite/Turso, kèm fixture và `yarn test:schema-sql --check`. Thử trên DB mẫu có dữ liệu cũ, đo truy vấn phân trang và xác nhận không mất snapshot. Chưa cần dependency hoặc worker mới.
- [ ] **Thử thủ công** đọc [quy ước](../tests/manual/README.md) trước khi chạy, bổ sung case vào [News](../tests/manual/news-inbox.md), [Publication](../tests/manual/publication.md), [Provenance](../tests/manual/knowledge-provenance.md), [Global Search](../tests/manual/global-search.md) và [context](../tests/manual/abot-add-context.md). Kiểm tra desktop bàn phím và mobile touch. Ghi ngày, commit, môi trường và kết quả. Bỏ qua case đã Pass nếu code liên quan chưa đổi.
- [ ] **Sau merge** áp dụng migration trước code đọc trường mới. Triển khai API tương thích ngược trước UI, Render trước Vercel nếu đổi contract Cbot. Bật từng nhóm nhỏ, kiểm tra số bài chuyển sai, lỗi khôi phục, số xoá và số bỏ qua do xung đột. Không chạy xoá thử trên dữ liệu thật.
- [ ] **Quay lui** tắt thao tác mới, giữ cột bổ sung và dữ liệu. Nếu lỗi dọn hoặc gia hạn, dừng purge trước khi hạ phiên bản, chỉ bật lại khi cron tôn trọng mọi hạn đã cấp. Nếu lỗi P4, tắt gợi ý hoặc ngữ cảnh Archive độc lập, giữ feed và Lesson hoạt động. Xoá vĩnh viễn không có Undo.

### Đồng bộ cris-code-intel

Đã bổ sung route Owner và ba model phụ vào map. Dùng lại các luồng đọc, ghi, Publication và đồng bộ nguồn.

```json
{
  "newEntryPoints": ["EP_API_NEWS_LIFECYCLE"],
  "newExecutionFlows": [],
  "newDataModels": ["NewsUndo", "NewsDecision", "NewsBlockedUrl"],
  "updatedDataModels": ["NewsItem", "NewsSource"],
  "updatedExecutionFlows": [
    "FLOW_NEWS_FEED_BROWSE_AND_STATE",
    "FLOW_NEWS_ADD_TO_LESSON",
    "FLOW_NEWS_RSS_CRON_SYNC",
    "FLOW_NEWS_INGEST_PIPELINE",
    "FLOW_PUBLICATION_LINK",
    "FLOW_GLOBAL_SEARCH_CMD_K",
    "FLOW_ABOT_CHAT_QUERY"
  ]
}
```
