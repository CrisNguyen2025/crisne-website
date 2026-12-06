import type { MetadataRoute } from "next";

/**
 * Owner-only workspace (ADR-0019, ADR-0022): disallow search-engine crawling across all routes,
 * including unlisted `/p/<token>` publication pages.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        disallow: "/",
      },
    ],
  };
}
