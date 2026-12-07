import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export const CGENT_EDITORIAL_CONTRACT_URI = "cgent://contracts/editorial";

export const CBOT_LESSON_TEMPLATES = {
  standard: {
    label: "Mẫu chuẩn (Khái niệm & Kiến trúc)",
    headings: [
      "Tổng quan & Bài toán",
      "Cơ chế hoạt động",
      "Ví dụ & Áp dụng thực tế",
      "Lưu ý & Trade-off",
    ],
  },
  comparison: {
    label: "So sánh giải pháp",
    headings: [
      "Bối cảnh & Tiêu chí so sánh",
      "So sánh chi tiết",
      "Khi nào chọn phương án nào?",
    ],
  },
  implementation: {
    label: "Hướng dẫn triển khai",
    headings: [
      "Mục tiêu & Yêu cầu",
      "Các bước triển khai",
      "Kiểm thử & Lỗi thường gặp",
    ],
  },
} as const;

export const CGENT_EDITORIAL_CONTRACT_MARKDOWN = `# CGent Editorial & Summarization Contract (Cbot + News Worker)

Nguồn chuẩn duy nhất đồng bộ giữa Cbot (\`lesson_content.py\`, \`news_lesson_draft.py\`), News Worker (\`summarizer.py\`) và Coding Agent trên IDE.

## 1. Cấu trúc Lesson & Ranh giới DOM (Cbot Structural Contract)

1. **Không dùng \`# H1\`:** Giao diện Reader đã render \`title\` làm \`<h1>\`. Chỉ chia mục bằng \`## H2\` và \`### H3\` để khớp mục lục \`On this page\` và heading anchor \`#[headingSlug]\` (\`ADR-0014\`).
2. **Ba bộ khung \`## H2\` chuẩn của Cbot** (chọn 1 khung khi tạo bài mới):
   - **Khái niệm & Kiến trúc (\`standard\`):** \`## Tổng quan & Bài toán\` -> \`## Cơ chế hoạt động\` -> \`## Ví dụ & Áp dụng thực tế\` -> \`## Lưu ý & Trade-off\`.
   - **So sánh giải pháp (\`comparison\`):** \`## Bối cảnh & Tiêu chí so sánh\` -> \`## So sánh chi tiết\` (ưu tiên bảng Markdown) -> \`## Khi nào chọn phương án nào?\`.
   - **Hướng dẫn triển khai (\`implementation\`):** \`## Mục tiêu & Yêu cầu\` -> \`## Các bước triển khai\` -> \`## Kiểm thử & Lỗi thường gặp\`.
3. **Ngân sách độ dài & Chunking:** Bài độc lập súc tích khoảng **400-800 từ**; mỗi đoạn văn \`<= 900\` ký tự để khớp ngưỡng cắt đoạn vector 3072d của \`HybridRagEngine\`.
4. **Callout chuẩn Lexical:** Dùng \`> [!INFO]\`, \`> [!WARNING]\`, \`> [!ERROR]\`, \`> [!SUCCESS]\` cho bất biến hoặc cảnh báo kỹ thuật thực chất.

## 2. Văn phong Kỹ sư & Chống AI-Slop (\`summarizer.py\` Contract)

1. **Vào thẳng cơ chế, không dàn dựng:** Mở câu bằng chủ thể kỹ thuật rõ ràng (\`<API/Cơ chế> giải quyết <vấn đề> bằng cách...\`). Cấm mở bài kiểu *"Bài viết này giới thiệu/bàn về"*, *"Dưới đây là"*, *"Cùng tìm hiểu"* và cấm câu kết tổng kết (*"Tóm lại"*, *"Nhìn chung"*, *"Rõ ràng"*).
2. **Cấm đối lập giả:** Không viết *"không phải X mà là Y"*, *"không chỉ X mà còn Y"*, *"không còn là A mà là B"* -> nói thẳng Y.
3. **Cấm từ thổi phồng / PR:** Bỏ các từ gắn mác cảm tính: *"đột phá"*, *"mang tính cách mạng"*, *"bước ngoặt"*, *"mở ra kỷ nguyên"*, *"toàn diện"*, *"mạnh mẽ"*, *"vượt trội"*, *"đắt giá nhất"*. Nêu cơ chế, số liệu, giới hạn hoặc version delta cụ thể để người đọc tự đánh giá.
4. **Không dùng gạch ngang dài (\`—\`):** Trong văn xuôi ngoài code block, dùng dấu phẩy, dấu hai chấm hoặc tách câu bằng dấu chấm thay cho dấu \`—\`.
5. **Mệnh đề tự đứng độc lập (Self-contained):** Gọi thẳng tên công nghệ, hàm, directive, phiên bản trong từng luận điểm; tránh đại từ mơ hồ (*"nó"*, *"công cụ này"*, *"cách trên"*).

## 3. Luồng Chưng cất \`/news\` -> \`Lesson\` qua Cbot (\`ADR-0017\`, \`ADR-0030\`)

1. **Đối chiếu trước bằng Cbot Vector Advisor:** Gọi \`cgent_distill_news_to_lesson({ action: "match", newsItemIds })\` (\`POST /api/news/match-batch\`) để lấy \`recommendedAction\`, \`suggestedTopicSlug\` và các cờ \`duplicateWarning\`, \`versionUpdateHint\`, \`contradictionWarning\`.
2. **Để Cbot tự dựng \`draft\` JSON:** Khi gọi \`action: "create_lesson" | "append_to_lesson"\`, không truyền tay \`draft\` (trừ khi Owner yêu cầu bố cục riêng) để \`cgent-mcp\` tự ủy quyền sang \`POST /api/news/draft-lesson\` (\`abot-news-lesson-draft v1.1\`), tự lọc trùng \`skipped: covered_in_lesson\` và ghi \`traceId\` lên Langfuse.

## 4. Các Chốt chặn Cứng (\`validateLessonMarkdown\`)

\`cgent_save_lesson\` từ chối ghi ngay tại máy cục bộ nếu phát hiện:
- Thẻ hệ thống nội bộ (\`<owner_memory>\`, \`<system>\`, \`<instructions>\`, \`<prompt>\`, \`<conversation_history>\`).
- Chuỗi giữ chỗ chưa hoàn thiện (\`[điền vào đây]\`, \`TODO:\`, hoặc dòng kết thúc bằng \`: ...\`).
- Khóa bí mật / token nhạy cảm bị lộ trực tiếp trong bài.
- Bài mới hoặc bài ghi đè toàn văn (\`writeMode="replace"\`) nhưng không có bất kỳ tiêu đề \`## H2\` hoặc \`### H3\` nào.
`;

const INTERNAL_TAG_RE =
  /<\/?(?:owner_memory|system|instructions?|prompt|conversation_history)\b/i;
const PLACEHOLDER_MARKER_RE = /\[điền vào đây\]|\bTODO\s*:/i;
const HEADING_H2_H3_RE = /^#{2,3}\s+\S/m;
const HYPE_BUZZWORD_RE =
  /\b(?:mang tính cách mạng|bước ngoặt|mở ra kỷ nguyên|đột phá|vượt trội|đắt giá nhất)\b/i;

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9-]{20,}\b/,
  /\bghp_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_\w{30,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
] as const;

const SLOP_PREFIXES = [
  "bài viết này giới thiệu",
  "bài viết này bàn về",
  "bài viết này nói về",
  "bài viết này chia sẻ",
  "dưới đây là",
  "cùng tìm hiểu",
  "tóm lại,",
  "nhìn chung,",
] as const;

const FALSE_CONTRAST_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["không phải ", " mà là "],
  ["không chỉ ", " mà còn "],
  ["không còn là ", " mà là "],
];

function containsLeakedSecret(text: string): boolean {
  if (text.includes("PRIVATE KEY-----")) {
    return true;
  }
  return SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

function hasTrailingColonEllipsis(prose: string): boolean {
  return prose.split(/\r?\n/).some((line) => line.trimEnd().endsWith(": ..."));
}

function hasSlopOpeningOrClosing(prose: string): boolean {
  return prose.split(/\r?\n/).some((rawLine) => {
    const line = rawLine.trim().toLowerCase();
    return SLOP_PREFIXES.some((prefix) => line.startsWith(prefix));
  });
}

function hasFalseContrast(prose: string): boolean {
  const sentences = prose.toLowerCase().split(/[.\n]/);
  return sentences.some((sentence) =>
    FALSE_CONTRAST_PAIRS.some(([left, right]) => {
      const idx = sentence.indexOf(left);
      return idx !== -1 && sentence.indexOf(right, idx + left.length) !== -1;
    })
  );
}

export interface LessonValidationResult {
  ok: boolean;
  error?: string;
  warnings: string[];
  wordCount: number;
}

export function stripFencedCodeBlocks(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const kept: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      kept.push(line);
    }
  }

  return kept.join("\n");
}

function countProseWords(prose: string): number {
  const tokens = prose
    .replace(/[#>*`|[\]()]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.length;
}

export function validateLessonMarkdown(
  markdown: string,
  options: { isFullBody: boolean }
): LessonValidationResult {
  const trimmed = markdown.trim();
  if (!trimmed) {
    return { ok: true, warnings: [], wordCount: 0 };
  }

  const prose = stripFencedCodeBlocks(trimmed);
  const wordCount = countProseWords(prose);

  if (INTERNAL_TAG_RE.test(prose)) {
    return {
      ok: false,
      error:
        "Bản nháp chứa thẻ hệ thống nội bộ không hợp lệ (<owner_memory>, <system>, <prompt>, ...).",
      warnings: [],
      wordCount,
    };
  }

  if (containsLeakedSecret(trimmed)) {
    return {
      ok: false,
      error:
        "Bản nháp chứa API key, token hoặc private key nhạy cảm; từ chối lưu theo quy tắc bảo mật CGent.",
      warnings: [],
      wordCount,
    };
  }

  if (PLACEHOLDER_MARKER_RE.test(prose) || hasTrailingColonEllipsis(prose)) {
    return {
      ok: false,
      error:
        "Bản nháp vẫn còn nội dung giữ chỗ chưa hoàn thiện (TODO:, [điền vào đây], hoặc ': ...').",
      warnings: [],
      wordCount,
    };
  }

  if (options.isFullBody && !HEADING_H2_H3_RE.test(prose)) {
    return {
      ok: false,
      error:
        "Bài học đầy đủ bắt buộc có ít nhất một tiêu đề '## H2' hoặc '### H3' để tạo mục lục On this page (xem resource cgent://contracts/editorial).",
      warnings: [],
      wordCount,
    };
  }

  const warnings: string[] = [];
  if (hasSlopOpeningOrClosing(prose)) {
    warnings.push(
      "Tránh mở/kết dàn dựng kiểu 'Bài viết này giới thiệu...', 'Dưới đây là...', 'Tóm lại,' (vào thẳng cơ chế kỹ thuật)."
    );
  }
  if (hasFalseContrast(prose)) {
    warnings.push(
      "Phát hiện mẫu đối lập giả ('không phải/chỉ/còn là X mà là/còn Y'); nên phát biểu trực tiếp mệnh đề chính."
    );
  }
  if (HYPE_BUZZWORD_RE.test(prose)) {
    warnings.push(
      "Phát hiện từ ngữ thổi phồng/PR ('đột phá', 'vượt trội', 'bước ngoặt', ...); ưu tiên nêu số liệu hoặc cơ chế trung tính."
    );
  }
  if (prose.includes("—")) {
    warnings.push(
      "Văn xuôi đang chứa dấu gạch ngang dài ('—'); chuẩn CGent ưu tiên dùng dấu phẩy, dấu hai chấm hoặc tách câu."
    );
  }
  if (options.isFullBody && wordCount > 1100) {
    warnings.push(
      `Độ dài phần văn xuôi (${wordCount} từ) vượt xa khung súc tích 400-800 từ của Cbot; cân nhắc cô đọng hoặc tách bài.`
    );
  }

  return { ok: true, warnings, wordCount };
}

export function registerEditorialResources(server: McpServer): void {
  server.registerResource(
    "cgent-editorial-contract",
    CGENT_EDITORIAL_CONTRACT_URI,
    {
      title: "CGent Editorial & Summarization Contract (Cbot + News Worker)",
      description:
        "Authoritative Cbot Lesson H2 templates, 400-800 word budget, RAG chunk sizing, No-AI-Slop prose rules, and validation guards.",
      mimeType: "text/markdown",
    },
    (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: CGENT_EDITORIAL_CONTRACT_MARKDOWN,
        },
      ],
    })
  );
}
