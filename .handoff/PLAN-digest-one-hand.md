# Digest · Ôn từng bài bằng một tay

**P0–P1 đã triển khai · 16/12/2026**. Bản flashcard tại `0595ec9` còn chờ thử thiết bị thật. Xem [spec P1](./specs/TASK-digest-one-hand-01.md) và [triển khai P2 A/B/C](./PLAN-digest-interactive-abc.md). Phần dưới giữ thiết kế ban đầu tại `67d1bde`.

## Quyết định sản phẩm

Tạo trang Owner tại `/digest` trong Next.js, nhãn “Hôm nay”. Giữ tên lệnh `/digest` để xem nhanh trong Cbot. Trên Home đổi đích của nút Digest thành trang này, giữ lệnh trong composer. Dùng chung theme Roadmap, đăng nhập, Lesson Reader và đường dẫn Topic. Mục tiêu là mở trang → chạm một lần để bắt đầu → tự nhớ lại → xem nguồn → chọn bước tiếp theo bằng cùng một tay.

Có hai nhu cầu khác nhau. Khi đang đứng trên xe, Owner có thể nhẩm và tự đối chiếu mà không cần bàn phím. Khi muốn ghi nhận lần ôn, Owner làm Quiz và xác nhận. Luôn ghi rõ “Ôn nhẩm · không đổi lịch” trước khi bắt đầu. Nếu chỉ có thời gian làm một việc, ưu tiên thử nghiệm vòng nhẩm này trước khi xây màn Quiz mới.

## Bằng chứng và giới hạn hiện tại

| Nguồn trong repo | Hệ quả cho thiết kế |
|---|---|
| `components/roadmap/PublicationHome.tsx`, SDK `ChatComposer.tsx`, `slash_commands.py#_handle_slash_digest` | Nút hiện gửi lệnh chat. Giữ đường xem tóm tắt và test mobile khi thay đích trên Home. |
| `lib/roadmap/owner-signals.ts`, `app/api/v1/roadmaps/signals/route.ts`, `lesson_status.py#split_due_and_upcoming_reviews` | Web chỉ đếm bài có lịch đã đến hạn. Python gom cả bài chưa có lịch. Danh sách ví dụ có giới hạn, không dùng độ dài danh sách làm tổng. |
| `quiz_commands.py`, `commands.py`, `app/api/v1/roadmaps/items/[id]/route.ts`, `lib/roadmap/fsrs.ts` | Quiz hiện là trả lời ngắn, có gọi LLM. Đạt ít nhất ceil(2N/3) và có Lesson ID mới có Preview. Với known, xác nhận gửi markReviewed, mặc định good. Không suy ngày ôn từ số câu đúng. |
| `rag_service/state/session_store.py` | Quiz trong RAM, TTL 20 phút, pending mặc định 10 phút. Có thể mất sớm khi service khởi động lại. |
| `components/news/NewsReaderPanel.tsx`, `hooks/use-tinder-swipe.ts` | News có vuốt trái để bỏ tin. Digest dùng cùng hướng để đưa bài ra khỏi lượt hiện tại. Hook News một chiều, cần kiểm tra trước khi dùng chung. |
| `docs/design-system.md`, `components/news/NewsDecisionBar.tsx` | Dùng Button, lucide-react, bg-card, border-border, biến editorial và safe area của hệ thống. Không có ngoại lệ theme mới. |

Kế thừa KH-2 trong [kế hoạch CGent](./PLAN-cgent-next-horizon.md). Kiểm tra Home thực tế trước khi lắp nút, tránh hai nơi cùng đếm bài. Theo ADR-0010, 0014, 0025, 0031. Tham khảo [RemNote](https://help.remnote.com/en/articles/7925835-the-flashcard-home) cho thao tác bắt đầu, [Anki](https://docs.ankiweb.net/manual/studying) cho nhịp tự nhớ rồi đối chiếu và [Readwise](https://docs.readwise.io/highlights/docs/faqs/reviewing-highlights) cho việc quay về nguồn.

## 1. Hôm nay

Một cột. Tiêu đề, phạm vi Topic, một dòng số liệu và danh sách văn bản có đường phân cách. Không dùng biểu đồ, streak, hero hay hàng bộ lọc. Thanh hành động cuối màn hình luôn có một nút chính. Desktop giữ cùng thứ tự và giới hạn chiều rộng theo Reader.

~~~
Hôm nay                            Tất cả Topic ▾
2 đến hạn · 4 chưa có lịch

Ôn trước
Vector Embeddings                   Quá hạn 2 ngày
Hybrid Search                       Đến hạn
Reranking                           Chưa có lịch
                                      Xem thêm 3

Học tiếp
Tracing                             Đang học 16 ngày

Cần xem xét                                     ▸
──────────────────────────────────────────────────
       [ Ôn nhẩm 3 bài ]          Đổi số bài
              Không đổi lịch ôn
~~~

- Mặc định tối đa 3 Lesson, mỗi Lesson một lượt nhẩm. Chọn 1 hoặc 3 bằng bảng dưới, không bắt chọn mỗi lần. Chạm tên để đọc, menu dòng có “Ôn riêng” và “Làm Quiz”. Đổi Topic trước phiên, giữ bộ lọc khi quay về. Không tự thay Topic không hợp lệ bằng toàn bộ.
- Xếp known có nextReviewAt ≤ now trước, tăng dần theo thời gian. Sau đó known chưa có lịch theo statusUpdatedAt cũ nhất, thiếu mốc lên đầu nhóm, dùng ID phá hoà. So sánh theo thời điểm UTC, ngày hiển thị theo múi giờ thiết bị. Bài hẹn tối nay chưa đến giờ vẫn nằm ở “Sắp tới”.
- Ví dụ có 2 đến hạn và 4 chưa có lịch, hiển thị đúng hai số, phiên chọn 2 + 1. Trong Cbot dùng “Có thể ôn 6” nếu tiếp tục gom hai nhóm. Đảm bảo MCP giữ tương thích trường cũ. Không gắn nhãn quá hạn cho bài chưa có lịch.
- Học tiếp lấy tối đa 2 learning, ưu tiên bài có mốc từ 14 ngày trở lên, dùng updatedAt nếu thiếu statusUpdatedAt. Khi không có learning, gợi ý một target đáp ứng điều kiện tiên quyết đã xác minh. Không tự đổi status khi mở.
- Khi hết bài có thể ôn, chuyển CTA sang học tiếp hoặc mở Topic. Nếu có lịch tiếp theo, hiển thị ngày. Nếu chưa có Lesson, dẫn về Roadmap. Lỗi truy vấn phải có “Thử lại”, không diễn giải dữ liệu lỗi thành hoàn thành.
- P2 mới thêm “Cần xem xét” thu gọn cho contradicts và News đã lưu, dẫn tới nơi xử lý gốc. Ẩn khi trống. Nếu News là số toàn hệ thống phải ghi rõ phạm vi. Không chặn phiên ôn khi News lỗi.

## 2. Phiên nhẩm bằng một tay

~~~
Vector Embeddings                         Bài 1/3
AI Engineering

Bạn còn nhớ gì về
“Cosine similarity”?

                 [Vùng đọc và vuốt]

──────────────────────────────────────────────────
      [ Xem đoạn gốc ]
     Để sau         •••         Dừng
~~~

Sau khi chạm “Xem đoạn gốc”, giữ tiêu đề, hiện đoạn trích có liên kết tới Lesson. Nút chính cùng vị trí chuyển thành “Bài tiếp”. Hai lựa chọn phụ là “Để sau” và “Làm Quiz”. Menu dưới cho phép dừng, mở nguồn, quay lại bài trước. Khi chưa xem nguồn, “Để sau” luôn có nút riêng. Sau khi xem, hiện gợi ý một lần “← Để sau · Tiếp →”. Đừng tự chuyển theo thời gian.

**Nguồn câu nhẩm.** Dùng tiêu đề mục có đoạn giải thích trong Lesson, lấy đoạn văn liền sau bằng bộ phân tích nội dung hiện có nếu phù hợp. Hiển thị văn bản an toàn, giữ liên kết về đúng mục khi có anchor. Bỏ qua mục rỗng, danh mục tài liệu, hình đơn lẻ, mã không có lời giải thích. Nếu thiếu mục, dùng tên bài và đoạn mở đầu. Nếu không có đoạn hợp lệ, cho đọc Lesson, loại khỏi số bài nhẩm, bù bằng bài hợp lệ kế tiếp. Nếu mọi bài đều thiếu, CTA mở Reader. Không tạo đáp án giả hay gọi LLM lúc mở trang.

| Trạng thái | Vuốt trái | Vuốt phải | Chạm nút chính |
|---|---|---|---|
| Chưa xem nguồn | Để sau | Hiện đoạn gốc | Hiện đoạn gốc |
| Đã xem nguồn | Để sau | Bài tiếp | Bài tiếp |
| Đang chọn chữ, mở menu, Quiz, Preview, gửi dữ liệu | Tắt | Tắt | Theo đúng nhãn |
| Tổng kết | Tắt | Tắt | Theo bước tiếp theo |

- “Để sau” đưa vào danh sách riêng cuối phiên. Không tự lặp, không sửa ngày hẹn. “Bài tiếp” chỉ tính đã xem. Sau lần vuốt cuối vẫn hoàn tác được. Giữ snapshot của bước trước gồm bài, trạng thái mở và bộ đếm. Hoàn tác bằng nút ở đáy cho tới thao tác kế tiếp, sau đó cho mở lại từ tổng kết. Chống ghi đúp khi quay lại.
- Thanh dưới ở trong luồng bố cục, vùng đọc cuộn riêng, có safe-area. Mục tiêu vùng chạm tối thiểu 44 × 44 CSS px bằng token sẵn có. Nút chính rộng ở giữa, thuận hai tay, không buộc với tới hai góc trên. Khi chữ lớn cho xuống hàng. Bàn phím không che input, CTA hoặc dòng cuối. Tránh đặt nút xác nhận ghi trùng vị trí nút chuyển câu ngay khi UI đổi.
- Chỉ bắt vuốt ngang trong thân bài. Chừa hai mép cho Back/Forward hệ điều hành, bỏ qua link, nút, input, vùng code cuộn ngang, chọn chữ và đa chạm. Giữ pan-y và pinch zoom. Vuốt dọc chỉ cuộn, không kéo sang bài tự động. Không gắn listener toàn trang.
- Thử ngưỡng khóa trục sau 8 px với |dx| ≥ 1,5 × |dy|. Đạt 20% chiều rộng vùng đọc thì hiện nhãn sẵn sàng bằng chữ và icon. Chỉ kích hoạt khi thả còn vượt ngưỡng. Kéo ngược, mất pointer, đổi hướng màn hình hoặc chuyển nền thì hủy. Một lần thả tối đa một hành động, chặn click phát sinh sau kéo. Thử thực tế trước khi chốt ngưỡng.
- Đo vùng đọc khi bắt đầu. Khi kéo chỉ cập nhật transform và opacity, tránh render React theo từng pixel. Tôn trọng reduced motion, giữ nhãn tĩnh. Dùng helper từ use-swipe-drawer và framer-motion nếu cần. Không thay ngưỡng của News.
- Tất cả thao tác có nút tương đương. Tab và Enter/Space dùng điều khiển native, Escape đóng bảng trước. Khi đổi bài đưa focus đến tiêu đề và thông báo số thứ tự bằng aria-live polite. Khi mở lời giải giữ focus hợp lý, không đọc lại toàn trang.

## 3. Kết thúc, quay lại và Quiz

Ví dụ “Đã xem 2/3 · Để sau 1 · Chưa đổi lịch ôn”. Nút “Xem lại 1 bài”, tùy chọn “Kết thúc”. Khi đã xem hết, kết thúc rõ ràng, cho chọn “Làm Quiz” theo từng bài. Nếu còn 8 bài ngoài phiên, ghi “Còn 8 bài khác” và chỉ mở lượt mới khi Owner chọn. Sau khi về Home, tổng đến hạn vẫn dựa trên lịch thật. Không dùng “Đã ôn xong hôm nay” cho phiên nhẩm.

- Chốt thứ tự ID lúc bắt đầu. Với phiên nhẩm chỉ lưu ID, vị trí, trạng thái mở và danh sách để sau trong sessionStorage theo Owner và Topic, có hạn trong ngày. Không lưu đoạn trích, lời đáp, token hay điểm. Kiểm lại quyền và phiên bản Lesson khi tiếp tục, dọn khi logout, đổi Owner hoặc kết thúc. Storage bị chặn thì dùng RAM. Bài đã xóa hoặc đã ôn nơi khác được bỏ qua có giải thích. Không hứa khôi phục sau khi đóng PWA hoặc đổi máy.
- P1 mở luồng Quiz hiện có đúng Lesson qua ngữ cảnh ID và Topic. Kiểm thử tên trùng, không dựa vào title. Nếu không thể đảm bảo đúng bài, mở Reader tương ứng để bắt đầu Quiz ở đó. Quay lại Digest giữ nguyên lượt. Chưa đưa lựa chọn A/B/C/D hoặc tự chấm vào lịch FSRS.
- P2 nếu cần Quiz trong trang, bổ sung dữ liệu có cấu trúc cho question, feedback, summary, preview và kết quả xác nhận qua proxy Owner. Dùng chung logic Quiz, không tách dữ liệu từ Markdown. Phiên có thread riêng để tránh clear_pending của cuộc chat. Gắn câu trả lời với đúng lượt và số câu, khóa submit khi đang chấm. Chỉ gọi sinh câu khi Owner chọn Quiz.
- Đạt và có Preview thì cho xem thay đổi, chạm “Xác nhận đã ôn” hoặc “Giữ nguyên”. Chưa đạt thì gợi ý đọc lại đoạn liên quan. Không tự chuyển sau khi chấm. Hiện ngày mới sau khi server trả lịch hoặc đọc lại thành công. Không ghi từ thao tác vuốt. Hết TTL thì cho bắt đầu lại Quiz của bài đó, giữ phiên nhẩm. Nếu mất mạng sau xác nhận, đọc lại trạng thái trước khi thử lại, không tự gửi lần hai. Kiểm tra hai tab và Preview cũ trước khi cho ghi.

## 4. Thứ tự triển khai và điểm dừng

### P0 · Kiểm tra giả thuyết trước khi mở route

- [ ] Rà slug Topic hiện có trên từng môi trường theo ADR-0014. Nếu đã có `digest`, giữ URL cũ, chọn đường dẫn trống trước khi thêm vào `lib/roadmap/paths.ts#RESERVED_TOPIC_SLUGS` và kiểm tra tạo, sửa, import Topic. Không tự đổi tên Topic.
- [ ] Thử mẫu 3 bài với một bài dài, một bài có code, một bài thiếu lịch. Test cả tay trái và phải, không hướng dẫn trước. So sánh nút thuần với nút kèm vuốt. Nếu vuốt phải hai lần dễ làm lướt qua lời giải, thử biến thể chỉ bật vuốt sau khi mở nguồn bằng chạm. Nếu vẫn nhầm, giữ nút và thu hẹp phạm vi vuốt.
- [ ] Cố định fixture dùng chung thời gian và ID cho web, Cbot, MCP. Bao gồm lịch đúng bằng now, sớm hơn, muộn hơn, null, lệch múi giờ, Topic trống và tổng lớn hơn limit. Trước khi sửa symbol chạy impact theo AGENTS.md, trace FastAPI bằng yarn intel.

### P1 · Phát hành nhỏ, dùng được trọn phiên

- [ ] Tạo `app/digest/page.tsx` dạng Server Component, kiểm quyền như `app/(news)/news/page.tsx` trước khi truy vấn. Dữ liệu private, no-store, không đưa vào sitemap, cache PWA hoặc Publication. Bổ sung truy vấn giới hạn trong `lib/roadmap/`, dùng chung điều kiện với owner-signals, tách số bài chưa hẹn. Không gọi MCP từ trình duyệt. Không tải toàn bộ HTML Lesson, chỉ lấy đoạn cần cho lượt qua server. Kiểm tra quyền lại ở mọi Server Action.
- [ ] Tách phần tương tác trong `components/digest/` thành màn hôm nay, phiên nhẩm và tổng kết. Dùng reducer với hành động reveal, defer, advance, undo, resume, finish. Nút và cử chỉ phát cùng hành động. Test không có đường ghi trạng thái học từ reducer.
- [ ] Nối Home, Reader, Quiz sẵn có. Cập nhật copy Cbot nếu tách số, giữ contract MCP và test `tests/unit/mobile-digest-button.test.tsx`, `tests/test_fsrs_and_digest.py` trong service. Cập nhật `.agents/skills/cris-code-intel/data/cris-workspace-map.json` cho luồng mới. Kiểm tra bằng `yarn intel status`.
- [ ] Không thêm schema, ENV, thư viện, cron hay re-index cho phần đọc. Nếu mở rộng payload Python, phát hành service tương thích ngược trước Next.js. Khi cần rút trang, trả nút Home về slash command, bảo toàn lịch và URL Topic.

### P2 · Chọn theo vấn đề quan sát được

| Nếu gặp | Thử nghiệm | Điều kiện giữ lại |
|---|---|---|
| Muốn ôn lúc chỉ có một phút | Nút “Một bài thôi” bắt đầu ngay từ Home | Vào thẳng bài, không thêm bước cho phiên mặc định |
| Nhớ đáp án nhưng khó diễn đạt | “Nói lại trong đầu” rồi mở từng ý từ danh sách gốc | Không thu âm, không tạo điểm giả, người dùng tìm ra ý mình thiếu |
| Hay để sau cùng một nội dung | “Ôn cặp dễ nhầm” cho hai khái niệm có bằng chứng từ Quiz Gaps | Có nguồn cho cả hai, Owner chủ động mở, không tự suy mâu thuẫn |
| Người dùng phải rời trang nhiều để làm Quiz | Quiz có cấu trúc trong trang theo mục 3 | Đúng bài, khôi phục được khi gián đoạn, xác nhận đúng một lần |
| Vuốt ngược khó bằng một tay | Tùy chọn đảo trái/phải trong menu phiên | Chỉ thêm sau khi thử cả hai tay, đảo đồng bộ nhãn và thao tác |

Không đưa cả năm thử nghiệm vào lần phát hành đầu. Nếu nhu cầu thực là ghi lịch không cần gõ, đánh giá riêng cơ chế tự chấm với Owner theo ADR-0025 và 0031 trước khi thay đổi quy tắc ghi.

## 5. Tiêu chí nghiệm thu

| Kịch bản | Kết quả bắt buộc |
|---|---|
| Từ Home, tay trái rồi tay phải | Tối đa hai chạm đến câu nhẩm đầu tiên. Hoàn tất 3 bài không bắt buộc bàn phím, không với góc trên. Có thể làm lại bằng nút thuần. |
| 10 lần cuộn dọc và chéo, vuốt từ mép, kéo ngược, đa chạm | Không nhảy bài ngoài ý muốn. Vuốt nhanh liên tiếp không bỏ qua trạng thái mở nguồn. |
| Để sau tất cả, hoàn tác ở bài cuối, mở lại | Tổng ID không trùng, không vòng lặp, phục hồi đúng bài và trạng thái, không cập nhật DB. |
| Màn 320, 390, 430 CSS px, ngang, PWA iOS và Chrome Android | Kiểm tra thiết bị thật cho xung đột Back và safe area. Tiêu đề dài, zoom 200%, code, dark mode và bàn phím không che nội dung. |
| VoiceOver hoặc TalkBack, bàn phím desktop, reduced motion | Đọc đúng bài, thao tác đủ bằng nút, không bẫy focus, không bắt buộc xem chuyển động. |
| Mất mạng, refresh, logout, đổi Owner, Visitor, link công khai | Phân biệt lỗi và rỗng. Không lộ số liệu, không phát lại xác nhận, không khôi phục nhầm phiên. |
| Quiz 1/3, 2/3, hủy, hết TTL, gửi hai lần | Chỉ Preview hợp lệ được xác nhận mới thay lịch. Đối chiếu lịch thật sau ghi. Ôn nhẩm không phát sinh gọi LLM hay mutation tiến độ. |

Trước khi chạy thủ công đọc `tests/manual/README.md` và các case liên quan, ghi ngày, commit, môi trường sau khi chạy. Đề xuất thêm `tests/manual/digest.md` khi triển khai. Ghi số lần chạm, vuốt nhầm và lần phải đổi tay trong buổi thử, không cần hệ thống analytics. Nếu người thử tưởng đã đổi lịch sau khi nhẩm, sửa nhãn trước khi phát hành.

Kiểm tra theo diff triển khai bằng verify-ci gồm `yarn tsc --noEmit -p .`, `yarn eslint <file đổi>`, `yarn test`, `yarn intel status`, `yarn doctor --since HEAD --check`. Nếu đổi service chạy thêm `.venv/bin/python -m pytest -q` và `.venv/bin/python -m evals validate` trong `roadmap-rag-assistant`. Sau khi thử thành công chỉ ghi quy ước vuốt vào design system nếu dùng chung thật sự.
