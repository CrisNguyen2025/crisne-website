import { describe, expect, it } from "vitest";
import { contentToHtml } from "@/lib/roadmap/content-utils";
import { markdownToSafeHtml } from "@/lib/roadmap/markdown";

describe("HTML sanitization & provenance marker preservation", () => {
  it("strips script, svg, template, srcdoc, event handlers, and javascript: URLs in contentToHtml", () => {
    const dirty = [
      '<p>Hello <span data-provenance-ref="c1"></span></p>',
      '<script>alert(1)</script>',
      '<svg onload="alert(2)"><circle /></svg>',
      '<template><img src=x onerror=alert(3)></template>',
      '<img src="https://example.com/a.png" onerror="alert(4)" &#x6f;&#x6e;load="alert(5)">',
      '<a href="javascript&#58;alert(6)">bad link</a>',
    ].join("");

    const clean = contentToHtml(dirty);
    expect(clean).toContain('<span data-provenance-ref="c1"></span>');
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<svg");
    expect(clean).not.toContain("<template");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("onload");
    expect(clean).not.toContain("javascript");
    expect(clean).toContain('href="#"');
  });

  it("preserves provenance markers while dropping XSS vectors in markdownToSafeHtml", () => {
    const md = 'Đoạn kiến thức quan trọng <span data-provenance-ref="prov-1"></span><script>evil()</script>';
    const html = markdownToSafeHtml(md);
    expect(html).toContain('<span data-provenance-ref="prov-1"></span>');
    expect(html).not.toContain("<script");
  });
});
