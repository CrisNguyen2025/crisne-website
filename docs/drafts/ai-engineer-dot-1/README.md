# Bản nháp đợt 1: kỹ năng LLM ứng dụng cho JD AI Engineer

Viết sâu 8 Lesson đã có trong Topic `ai-architecture` nhưng chưa có nội dung. Chờ Owner duyệt, **chưa nạp vào CGent**.

| # | Lesson | Nên đọc trước |
|---|---|---|
| 01 | [RAG](./01-rag.md) | |
| 02 | [Embedding Model](./02-embedding-model.md) | |
| 03 | [Vector Database](./03-vector-database.md) | 02 |
| 04 | [Hybrid Search](./04-hybrid-search.md) | 02 |
| 05 | [Reranking](./05-reranking.md) | 04 |
| 06 | [Agent Loop](./06-agent-loop.md) | 07 |
| 07 | [Tool Calling](./07-tool-calling.md) | |
| 08 | [LLM-as-a-Judge](./08-llm-as-a-judge.md) | 01 |

## Cách nạp

1. Phần dưới frontmatter của mỗi file là `contentMarkdown` của `cgent_save_lesson`.
2. `lessonId` trong frontmatter lấy từ dữ liệu local. Phải đối chiếu với production bằng `cgent_list_topics` và `cgent_get_lesson` trước khi ghi.
3. Nếu bài trên production đã có nội dung thì so từng mục `## H2`, không ghi đè.
