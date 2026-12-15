# Bản nháp đợt 2: ML nền tảng, Python và FastAPI cho JD AI Engineer

8 Lesson mới, phủ 7 mã kỹ năng bắt buộc còn trống trong [`docs/jd/skills.md`](../../jd/skills.md). Chờ Owner duyệt, **chưa nạp vào CGent**.

| # | Lesson | Mã | Topic đề xuất | Nên đọc trước |
|---|---|---|---|---|
| 01 | [Machine Learning với scikit-learn](./01-machine-learning-scikit-learn.md) | `ML-CORE` | `ml-foundations` | |
| 02 | [Đánh giá mô hình](./02-danh-gia-mo-hinh.md) | `ML-EVAL` | `ml-foundations` | 01 |
| 03 | [Vòng lặp huấn luyện PyTorch](./03-vong-lap-huan-luyen-pytorch.md) | `DL-CORE` | `ml-foundations` | 01 |
| 04 | [So sánh PyTorch, TensorFlow, scikit-learn](./04-so-sanh-framework-ml.md) | `DL-CORE` | `ml-foundations` | 01, 03 |
| 05 | [NLP từ TF-IDF tới LLM](./05-nlp-co-ban.md) | `NLP` | `ml-foundations` | 01 |
| 06 | [Kiến trúc Transformer](./06-kien-truc-transformer.md) | `TRANSFORMER` | `ml-foundations` | 03, 05 |
| 07 | [Python cho AI Engineer](./07-python-cho-ai-engineer.md) | `PYTHON` | `backend-roadmap` | |
| 08 | [FastAPI cho AI Service](./08-fastapi-cho-ai-service.md) | `BACKEND-API` | `backend-roadmap` | 07 |

## Trạng thái kiểm chứng code

- **Đã chạy:** code trong bài 02, 05, 06, 07, 08.
- **Mới kiểm tra cú pháp:** code scikit-learn và PyTorch trong bài 01, 03, 04, vì máy chưa cài hai thư viện này.

## Cách nạp

1. Topic `ml-foundations` chưa tồn tại trong dữ liệu local. Cần tạo Topic cùng 3 Section ghi trong frontmatter trước.
2. Phần dưới frontmatter của mỗi file là `contentMarkdown` của `cgent_save_lesson`. Phải truyền `status: "target"`, vì mặc định khi tạo là `known`.
3. Tìm bài trùng trên production bằng `cgent_search_knowledge` trước khi tạo.
