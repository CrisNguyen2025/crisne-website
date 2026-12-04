import { describe, expect, it } from "vitest";
import {
  computeTitleSimilarity,
  extractCanonicalEntityKey,
  normalizeTitleForCompare,
} from "@/lib/news/dedupe";

describe("news title dedupe helpers", () => {
  it("normalizes Vietnamese diacritics and punctuation consistently", () => {
    expect(normalizeTitleForCompare("Đánh giá Next.js 16: Cải thiện tốc độ build!")).toBe(
      "danh gia next js 16 cai thien toc do build"
    );
  });

  it("scores near-identical titles high and unrelated titles low", () => {
    const similar = computeTitleSimilarity(
      "OpenAI ra mắt mô hình GPT-5 hỗ trợ suy luận nhanh hơn",
      "OpenAI vừa ra mắt mô hình GPT 5 hỗ trợ suy luận nhanh"
    );
    const distinct = computeTitleSimilarity(
      "OpenAI ra mắt mô hình GPT-5 hỗ trợ suy luận nhanh hơn",
      "Hướng dẫn cấu hình Cloudflare R2 cho Next.js App Router"
    );

    expect(similar).toBeGreaterThanOrEqual(0.72);
    expect(distinct).toBeLessThan(0.4);
  });

  it("extracts canonicalEntityKey across GitHub, arXiv, YouTube, HuggingFace, npm, and PyPI URLs", () => {
    expect(extractCanonicalEntityKey("https://github.com/vercel/next.js")).toBe("github:vercel/next.js");
    expect(extractCanonicalEntityKey("https://github.com/vercel/next.js/issues/12345")).toBe(
      "github:vercel/next.js#12345"
    );
    expect(extractCanonicalEntityKey("https://arxiv.org/pdf/2611.01234v2.pdf")).toBe("arxiv:2611.01234");
    expect(extractCanonicalEntityKey("https://arxiv.org/abs/2611.01234")).toBe("arxiv:2611.01234");
    expect(extractCanonicalEntityKey("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube:dQw4w9WgXcQ");
    expect(extractCanonicalEntityKey("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe(
      "youtube:dQw4w9WgXcQ"
    );
    expect(extractCanonicalEntityKey("https://huggingface.co/datasets/openai/gsm8k")).toBe(
      "hf:datasets:openai/gsm8k"
    );
    expect(extractCanonicalEntityKey("https://www.npmjs.com/package/@ai-sdk/openai")).toBe(
      "npm:@ai-sdk/openai"
    );
    expect(extractCanonicalEntityKey("https://pypi.org/project/pydantic/")).toBe("pypi:pydantic");
    expect(extractCanonicalEntityKey("https://example.org/blog/post-1")).toBeNull();
  });
});
