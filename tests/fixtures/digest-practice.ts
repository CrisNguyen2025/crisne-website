import type { PracticeQuestion } from "@/packages/cgent-mcp/src/practice-contract";

const lessons = [
  {
    title: "Tìm kiếm",
    quote:
      "Reranking chấm lại một tập ứng viên có sẵn. Hybrid Search kết hợp kết quả của nhiều phương thức truy xuất.",
    claim: "Reranking bắt buộc phải tìm thêm tài liệu mới.",
    truth: false,
    pair: ["Reranking", "Hybrid Search"],
    compare: "Bạn cần chấm lại đúng 20 kết quả hiện có. Chọn bước nào?",
    scene:
      "Đã có 20 tài liệu. Chỉ được đổi thứ tự, không được thêm hay loại tài liệu. Chọn cách xử lý.",
    right: "Chấm lại 20 tài liệu và sắp theo điểm mới.",
    wrong: "Thay toàn bộ kết quả bằng một truy vấn khác.",
    third: "Lọc bỏ mười tài liệu cuối.",
    explanation:
      "Reranking xếp lại tập hiện có. Hybrid Search kết hợp nhiều phương thức truy xuất.",
    reasons: [
      "Truy vấn khác có thể thay đổi tập tài liệu.",
      "Lọc bỏ làm thay đổi số lượng yêu cầu.",
    ],
  },
  {
    title: "Xử lý dữ liệu",
    quote:
      "Hàng đợi FIFO lấy phần tử vào sớm nhất trước. Ngăn xếp LIFO lấy phần tử thêm sau cùng trước.",
    claim: "FIFO lấy phần tử vào sớm nhất trước.",
    truth: true,
    pair: ["FIFO", "LIFO"],
    compare: "Cơ chế nào lấy phần tử vào trước ra trước?",
    scene:
      "Các yêu cầu cùng mức ưu tiên lần lượt đến theo thứ tự X, Y, Z. Cần phục vụ đúng thứ tự đến. Chọn thứ tự.",
    right: "X, Y, Z",
    wrong: "Z, Y, X",
    third: "Y, X, Z",
    explanation: "FIFO giữ thứ tự đến. LIFO lấy phần tử mới nhất trước.",
    reasons: ["Z đến cuối, không thể phục vụ đầu tiên.", "Y đến sau X."],
  },
  {
    title: "Đo lường",
    quote:
      "Recall là tỷ lệ mục liên quan đã tìm được trên tổng số mục liên quan. Precision là tỷ lệ mục liên quan trong kết quả trả về.",
    claim: "Recall dùng tổng số mục trả về làm mẫu số.",
    truth: false,
    pair: ["Recall", "Precision"],
    compare: "Chỉ số nào dùng tổng số mục liên quan làm mẫu số?",
    scene:
      "Có 10 mục liên quan. Hệ thống trả về 5 mục, trong đó 4 mục liên quan. Recall bằng bao nhiêu?",
    right: "40%",
    wrong: "80%",
    third: "50%",
    explanation:
      "Recall dùng tổng số mục liên quan. Precision dùng tổng số mục trả về.",
    reasons: ["4/5 là precision.", "5 bao gồm một mục không liên quan."],
  },
];
export const practiceFixtures = lessons.map((l, i) => {
  const evidence = { quote: l.quote };
  const questions: PracticeQuestion[] = [
    {
      kind: "true_false",
      id: "a",
      prompt: l.claim,
      correctOptionId: String(l.truth),
      options: [
        { id: "true", text: "Đúng", reason: l.explanation },
        { id: "false", text: "Sai", reason: l.explanation },
      ],
      explanation: l.explanation,
      evidence,
    },
    {
      kind: "comparison",
      id: "b",
      prompt: l.compare,
      options: l.pair.map((text, n) => ({
        id: String(n),
        text,
        reason: l.explanation,
      })),
      correctOptionId: "0",
      explanation: l.explanation,
      evidence,
    },
    {
      kind: "scenario",
      id: "c",
      prompt: l.scene,
      options: [
        { id: "x", text: l.wrong, reason: l.reasons[0] },
        { id: "y", text: l.right },
        { id: "z", text: l.third, reason: l.reasons[1] },
      ],
      correctOptionId: "y",
      explanation: l.explanation,
      evidence,
    },
  ];
  return {
    id: `abc-${i}`,
    title: l.title,
    content: `<h2>Nguyên tắc</h2><p>${l.quote}</p>`,
    questions,
  };
});
