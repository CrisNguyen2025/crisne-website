export interface TechstackSourceSuggestion {
  tech: string;
  name: string;
  repoSlug: string;
  feedUrl: string;
}

interface KnownTechCatalogEntry {
  canonical: string;
  repoSlug: string;
  aliases: readonly string[];
}

const KNOWN_TECH_REPOS: readonly KnownTechCatalogEntry[] = [
  { canonical: "Next.js", repoSlug: "vercel/next.js", aliases: ["nextjs", "next.js"] },
  { canonical: "React", repoSlug: "facebook/react", aliases: ["react", "react 19"] },
  { canonical: "Tailwind CSS", repoSlug: "tailwindlabs/tailwindcss", aliases: ["tailwind", "tailwindcss"] },
  { canonical: "Prisma", repoSlug: "prisma/prisma", aliases: ["prisma"] },
  { canonical: "Zod", repoSlug: "colinhacks/zod", aliases: ["zod"] },
  { canonical: "Vitest", repoSlug: "vitest-dev/vitest", aliases: ["vitest"] },
  { canonical: "Playwright", repoSlug: "microsoft/playwright", aliases: ["playwright"] },
  { canonical: "React Query", repoSlug: "TanStack/query", aliases: ["react-query", "tanstack query"] },
  { canonical: "LangGraph / LangChain", repoSlug: "langchain-ai/langgraph", aliases: ["langgraph", "langchain"] },
  { canonical: "FastAPI", repoSlug: "fastapi/fastapi", aliases: ["fastapi"] },
  { canonical: "Pydantic", repoSlug: "pydantic/pydantic", aliases: ["pydantic"] },
  { canonical: "HTTPX", repoSlug: "encode/httpx", aliases: ["httpx"] },
  { canonical: "Tokio", repoSlug: "tokio-rs/tokio", aliases: ["tokio"] },
  { canonical: "Axum", repoSlug: "tokio-rs/axum", aliases: ["axum"] },
  { canonical: "Framer Motion", repoSlug: "motiondivision/motion", aliases: ["framer-motion", "framer motion"] },
  { canonical: "Lexical", repoSlug: "facebook/lexical", aliases: ["lexical"] },
  { canonical: "Langfuse", repoSlug: "langfuse/langfuse", aliases: ["langfuse"] },
];

function extractGithubRepoFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.toLowerCase().replace(/^www\./, "") !== "github.com") {
      return null;
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    return `${parts[0]}/${parts[1].replace(/\.git$/i, "")}`.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Maps detected GitHub Connector tech names into 1-tap `github_release` News Source suggestions,
 * omitting repositories already followed in `existingSources`.
 */
export function buildTechstackSourceSuggestions(
  detectedTech: readonly string[],
  existingSources: ReadonlyArray<{ feedUrl: string }>
): TechstackSourceSuggestion[] {
  if (detectedTech.length === 0) return [];
  const existingRepos = new Set(
    existingSources
      .map((s) => extractGithubRepoFromUrl(s.feedUrl))
      .filter((slug): slug is string => Boolean(slug))
  );

  const detectedLower = new Set(detectedTech.map((t) => t.trim().toLowerCase()));
  const suggestions: TechstackSourceSuggestion[] = [];
  const seenRepos = new Set<string>();

  for (const entry of KNOWN_TECH_REPOS) {
    if (!detectedLower.has(entry.canonical.toLowerCase())) continue;
    const repoKey = entry.repoSlug.toLowerCase();
    if (existingRepos.has(repoKey) || seenRepos.has(repoKey)) continue;
    seenRepos.add(repoKey);
    suggestions.push({
      tech: entry.canonical,
      name: `${entry.canonical} Releases`,
      repoSlug: entry.repoSlug,
      feedUrl: `https://github.com/${entry.repoSlug}/releases`,
    });
  }
  return suggestions;
}

function buildTechAliases(tech: string): string[] {
  const known = KNOWN_TECH_REPOS.find(
    (entry) => entry.canonical.toLowerCase() === tech.toLowerCase()
  );
  if (known) return [...known.aliases];
  const lower = tech.trim().toLowerCase();
  return lower.length >= 3 ? [lower] : [];
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Deterministic 0-LLM match checking whether a NewsItem touches any dependency in Owner's GitHub repos.
 */
export function matchNewsItemToOwnerTech(
  item: { title: string; tags?: readonly string[]; canonicalUrl?: string | null },
  detectedTech: readonly string[]
): string | null {
  if (detectedTech.length === 0) return null;

  const urlRepo = item.canonicalUrl ? extractGithubRepoFromUrl(item.canonicalUrl) : null;
  const tagSet = new Set((item.tags ?? []).map((t) => t.trim().toLowerCase()));
  const titleLower = (item.title || "").toLowerCase();

  for (const tech of detectedTech) {
    const known = KNOWN_TECH_REPOS.find(
      (entry) => entry.canonical.toLowerCase() === tech.toLowerCase()
    );
    if (urlRepo && known && known.repoSlug.toLowerCase() === urlRepo) {
      return tech;
    }
    const aliases = buildTechAliases(tech);
    for (const alias of aliases) {
      if (tagSet.has(alias)) return tech;
      const boundaryRe = new RegExp(`(^|[^a-z0-9])${escapeRegExp(alias)}([^a-z0-9]|$)`, "i");
      if (boundaryRe.test(titleLower)) return tech;
    }
  }
  return null;
}
