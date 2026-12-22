import type { MetadataRoute } from "next";

/**
 * Owner-only workspace (ADR-0019, ADR-0022): disallow crawling everywhere except `/p/`, so an agent that
 * honours robots can read a link it was handed. Those pages stay `noindex, nofollow`.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/p/",
        disallow: "/",
      },
    ],
  };
}
