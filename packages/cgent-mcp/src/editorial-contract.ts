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
5. **Sơ đồ Mermaid:** Reader render fenced code block có ngôn ngữ \`mermaid\` thành sơ đồ SVG (\`securityLevel: "strict"\`); sơ đồ lỗi cú pháp hiện lại dạng code.
   - Đặt sơ đồ trong \`## Cơ chế hoạt động\` hoặc \`## Ví dụ & Áp dụng thực tế\`, ngay sau đoạn văn nó minh hoạ. Không gom sơ đồ ra một mục hay Lesson riêng.
   - Chỉ dùng \`flowchart\`, \`sequenceDiagram\`, \`stateDiagram-v2\`, \`classDiagram\`, \`erDiagram\`; tối đa khoảng 20 node; nhãn ngắn, tiếng Việt hoặc tên kỹ thuật gốc.
   - Dòng đầu sau khai báo loại sơ đồ là \`accTitle: <mô tả ngắn>\` cho trình đọc màn hình.
   - Không dùng \`click\`, \`href\` hay HTML trong nhãn.

## 2. Văn phong Kỹ sư & Chống AI-Slop (\`summarizer.py\` Contract)

1. **Vào thẳng cơ chế, không dàn dựng:** Mở câu bằng chủ thể kỹ thuật rõ ràng (\`<API/Cơ chế> giải quyết <vấn đề> bằng cách...\`). Cấm mở bài kiểu *"Bài viết này giới thiệu/bàn về"*, *"Dưới đây là"*, *"Cùng tìm hiểu"* và cấm câu kết tổng kết (*"Tóm lại"*, *"Nhìn chung"*, *"Rõ ràng"*).
2. **Cấm đối lập giả:** Không viết *"không phải X mà là Y"*, *"không chỉ X mà còn Y"*, *"không còn là A mà là B"* -> nói thẳng Y.
3. **Cấm từ thổi phồng / PR:** Bỏ các từ gắn mác cảm tính: *"đột phá"*, *"mang tính cách mạng"*, *"bước ngoặt"*, *"mở ra kỷ nguyên"*, *"toàn diện"*, *"mạnh mẽ"*, *"vượt trội"*, *"đắt giá nhất"*. Nêu cơ chế, số liệu, giới hạn hoặc version delta cụ thể để người đọc tự đánh giá.
4. **Không dùng gạch ngang dài (\`—\`):** Trong văn xuôi ngoài code block, dùng dấu phẩy, dấu hai chấm hoặc tách câu bằng dấu chấm thay cho dấu \`—\`.
5. **Mệnh đề tự đứng độc lập (Self-contained):** Gọi thẳng tên công nghệ, hàm, directive, phiên bản trong từng luận điểm; tránh đại từ mơ hồ (*"nó"*, *"công cụ này"*, *"cách trên"*).

### Tóm tắt News Item: bản ngắn và bản chi tiết

- **Bản ngắn (News Worker):** video Owner share từ điện thoại chỉ có \`tldr\` và tối đa 3 takeaways, để lướt và chọn bài.
- **Bản chi tiết (Coding Agent, mặc định khi ghi qua MCP):** bài đưa tới Coding Agent là bài Owner đã chọn. Đọc nguyên bản nguồn rồi viết:
  - \`takeaways\`: đủ mọi luận điểm có thật trong nguồn (trần 20 ý), mỗi ý nêu cơ chế, số liệu, API/CLI, phiên bản hoặc trade-off cụ thể.
  - \`whyItMatters\`: hệ quả thực tế. \`caveats\`: giới hạn, điều kiện áp dụng, breaking change. \`codeOrCommands\`: lệnh hoặc code có trong nguồn.
  - \`cgent_capture_news_url\` chỉ nhận \`tldr\` và \`takeaways\`, nên đưa lưu ý quan trọng vào takeaways.
- Độ dài theo lượng thông tin của nguồn. Nguồn mỏng thì viết ít ý, không độn, không lặp \`tldr\`.

## 3. Luồng Chưng cất \`/news\` -> \`Lesson\` bởi Coding Agent (\`ADR-0017\`, \`ADR-0031\`)

1. **Đối chiếu không tốn LLM server:** Gọi \`cgent_distill_news_to_lesson({ action: "match", newsItemIds })\` (\`matchMode="cbot"\` dùng vector cosine/deterministic clustering hoặc \`matchMode="keyword"\` đọc thẳng DB) rồi đọc bài đích bằng \`cgent_get_lesson\` để nắm dàn ý \`## H2\` và nội dung cũ.
2. **Coding Agent tự soạn \`draft\` JSON (0 token server):** Khi gọi \`action: "create_lesson" | "append_to_lesson"\`, tự cung cấp \`sources[].statements[]\` (gắn \`statementId\` \`S1..Sn\`) và \`draft.sections[]\` chuẩn mục 1–2:
   - Dùng \`placement: "replace_h2"\` để tổng hợp viết lại trọn vẹn một mục \`## H2\` hiện có thành tài liệu evergreen súc tích (bảo toàn thẻ \`<h2>\` gốc và chuyển các \`KnowledgeProvenance\` cũ sang *"Nguồn tham khảo của bài"* thay vì biến bài thành nhật ký nối đuôi).
   - Dùng \`placement: "existing_h2"\` khi chỉ bổ sung một ví dụ/lưu ý độc lập vào cuối mục \`H2\`, hoặc \`placement: "new_h2"\` khi mở khía cạnh mới.
   - Nếu 1 \`NewsItem\` chạm nhiều \`Lesson\` hoặc nhiều \`Topic\` khác nhau (\`1 News -> N Lessons\`), gọi \`cgent_distill_news_to_lesson\` lần lượt cho từng \`Lesson\` đích với đúng tập \`statements\` tương ứng.
   - Ngoài luồng \`/news\`, có thể dùng \`cgent_save_lesson({ writeMode: "replace_h2", targetSectionH2, contentMarkdown })\` để tái cấu trúc gọn một mục \`## H2\` có sẵn.

## 4. Các Chốt chặn Cứng (\`validateLessonMarkdown\`)

\`cgent_save_lesson\` từ chối ghi ngay tại máy cục bộ nếu phát hiện:
- Thẻ hệ thống nội bộ (\`<owner_memory>\`, \`<system>\`, \`<instructions>\`, \`<prompt>\`, \`<conversation_history>\`).
- Chuỗi giữ chỗ chưa hoàn thiện (\`[điền vào đây]\`, \`TODO:\`, hoặc dòng kết thúc bằng \`: ...\`).
- Khóa bí mật / token nhạy cảm bị lộ trực tiếp trong bài.
- Bài mới hoặc bài ghi đè toàn văn (\`writeMode="replace"\`) nhưng không có bất kỳ tiêu đề \`## H2\` hoặc \`### H3\` nào.

## 5. Chuẩn Khởi tạo Topic mới & Scan Tài liệu gốc (Official-Docs-First)

1. **Một nguồn chính thống làm bản nền (Phase 1: Base):** Khi tạo \`Topic\` ngôn ngữ hoặc framework (ví dụ Go, Python, Next.js), chốt **1 nguồn tài liệu gốc duy nhất** (\`go.dev/doc\`, \`docs.python.org/3/\`, \`nextjs.org/docs\`), xác định phiên bản ổn định mới nhất, **đọc release notes của phiên bản đó** trước khi biên soạn và ghi phiên bản vào \`Topic.description\`. Nếu Owner dùng bản cũ hơn, ghim URL theo bản đó (ví dụ \`docs.python.org/3.13/\`), vì URL không ghim luôn trỏ tới bản mới nhất. Bản nền chỉ gồm ngôn ngữ lõi, spec, stdlib và toolchain chính thức; thư viện bên thứ ba tách sang \`Topic\` riêng (như \`Backend\`) hoặc bổ sung ở Phase 2 (làm giàu từ \`/news\` và dự án thực tế).
2. **\`Topic.description\` là đoạn giới thiệu chủ thể, không phải mục lục:** UI hiển thị \`description\` dạng văn bản thuần (\`sm:text-lg\`) ngay dưới \`<h1>\`. Viết **1–2 câu (~100–220 ký tự)** giải thích bản thân chủ thể là gì, điểm cốt lõi và bài toán phù hợp, kèm nguồn gốc chính thống (và ranh giới tách Topic nếu cần). Cấm liệt kê lại danh sách \`Section\` sau dấu \`:\`, cấm nhồi tên API/package lẻ, cấm ngoặc đơn lồng nhiều tầng và cấm dùng backtick Markdown.
3. **Cấu trúc \`Section\` và \`Lesson\`:** Đối chiếu \`cgent_list_topics\` trước khi tạo để tránh trùng phạm vi. Chia **5–8 \`Section\`** theo trục mục lục tài liệu gốc (không đánh số cứng vào tên \`Section\`), mỗi \`Section\` có \`description\` 1 câu ngắn. Tạo \`Lesson\` với \`status: "target"\`, sắp xếp thứ tự bằng \`reorder_lessons\` và nối đồ thị \`prerequisite\` không chu trình.
4. **Kiểm độ phủ 5 câu hỏi (không phải khung Section):** Sau khi có dàn ý, xác nhận mỗi câu hỏi sau có ít nhất một \`Lesson\` hoặc mục \`## H2\` trả lời: vì sao có và khi nào nên chọn; hoạt động thế nào; dùng hằng ngày ra sao; giới hạn và bẫy; kiểm thử và vận hành. Không đặt tên hay sắp \`Section\` theo 5W1H, không tạo \`Section\` mở đầu cố định; tối đa một \`Lesson\` mở đầu khi tài liệu gốc có nguồn cho \`Lesson\` đó.
5. **Ghi nguồn bằng link bấm được, đặt ngay tại câu dùng nguồn:** \`[go.dev/ref/mem](https://go.dev/ref/mem)\`. Nhãn giữ nguyên URL rút gọn để tìm kiếm được; URL trỏ tới đúng trang hoặc anchor. Không ghi nguồn trong backtick, không gom thành mục \`## Nguồn\` cuối bài. \`KnowledgeRelation\` chỉ nối \`Lesson\` với \`Lesson\`; \`KnowledgeProvenance\` dành cho nội dung chưng cất từ \`/news\`.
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
