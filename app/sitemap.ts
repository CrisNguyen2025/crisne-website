import type { MetadataRoute } from "next";

/**
 * Owner-only workspace (ADR-0019, ADR-0022): Topic and Lesson slugs are private and must never
 * be listed in a public sitemap; unlisted Publication links (/p/<token>) carry `noindex, nofollow`.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [];
}
