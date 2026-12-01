import { describe, expect, it, vi } from "vitest";
import {
  fetchStableGithubReleasesFallback,
  filterStableVersionEntries,
  isGithubCommitsFeedUrl,
  isGithubVersionFeedUrl,
  isPrereleaseVersionLabel,
  parseGithubRepoFeedUrl,
} from "@/lib/news/versioning";

const publicLookup = vi.fn(async () => [{ address: "140.82.121.6", family: 4 }]);

describe("news versioning helpers", () => {
  it("parses GitHub repo releases, tags, and commits atom feed URLs", () => {
    expect(parseGithubRepoFeedUrl("https://github.com/vercel/next.js/releases.atom")).toEqual({
      owner: "vercel",
      repo: "next.js",
      kind: "releases",
    });
    expect(parseGithubRepoFeedUrl("https://github.com/vercel/next.js/tags.atom")).toEqual({
      owner: "vercel",
      repo: "next.js",
      kind: "tags",
    });
    expect(parseGithubRepoFeedUrl("https://github.com/vercel/next.js/commits.atom")).toEqual({
      owner: "vercel",
      repo: "next.js",
      kind: "commits",
    });
    expect(parseGithubRepoFeedUrl("https://github.com/vercel/next.js/commits/canary.atom")).toEqual({
      owner: "vercel",
      repo: "next.js",
      kind: "commits",
    });
    expect(parseGithubRepoFeedUrl("https://nextjs.org/feed.xml")).toBeNull();

    expect(isGithubVersionFeedUrl("https://github.com/vercel/next.js/releases.atom")).toBe(true);
    expect(isGithubVersionFeedUrl("https://github.com/vercel/next.js/tags.atom")).toBe(true);
    expect(isGithubVersionFeedUrl("https://github.com/vercel/next.js/commits.atom")).toBe(false);
    expect(isGithubCommitsFeedUrl("https://github.com/vercel/next.js/commits.atom")).toBe(true);
  });

  it("distinguishes prerelease tags from stable semver releases", () => {
    expect(isPrereleaseVersionLabel("v16.5.0-canary.76")).toBe(true);
    expect(isPrereleaseVersionLabel("v16.5.0-rc.1")).toBe(true);
    expect(isPrereleaseVersionLabel("v16.5.0-preview.0")).toBe(true);
    expect(isPrereleaseVersionLabel("16.0.0-beta.0")).toBe(true);
    expect(isPrereleaseVersionLabel("v2.0.0-alpha.3")).toBe(true);
    expect(isPrereleaseVersionLabel("next@16.5.0-nightly.1")).toBe(true);

    expect(isPrereleaseVersionLabel("v16.4.6")).toBe(false);
    expect(isPrereleaseVersionLabel("v12.6.3")).toBe(false);
    expect(isPrereleaseVersionLabel("Next.js 16.4.6")).toBe(false);
    expect(isPrereleaseVersionLabel("Release 2.1.0")).toBe(false);
  });

  it("filters out prerelease entries by URL tag or title", () => {
    const entries = [
      { url: "https://github.com/vercel/next.js/releases/tag/v16.5.0-rc.1", title: "v16.5.0-rc.1" },
      { url: "https://github.com/vercel/next.js/releases/tag/v16.5.0-canary.76", title: "v16.5.0-canary.76" },
      { url: "https://github.com/vercel/next.js/releases/tag/v16.4.6", title: "v16.4.6" },
    ];
    const filtered = filterStableVersionEntries(entries);
    expect(filtered.filteredPrereleaseCount).toBe(2);
    expect(filtered.entries).toEqual([
      { url: "https://github.com/vercel/next.js/releases/tag/v16.4.6", title: "v16.4.6" },
    ]);
  });

  it("falls back to GitHub Releases API to return only stable releases", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            tag_name: "v16.5.0-canary.76",
            name: "v16.5.0-canary.76",
            html_url: "https://github.com/vercel/next.js/releases/tag/v16.5.0-canary.76",
            draft: false,
            prerelease: true,
            published_at: "2026-11-30T23:17:39Z",
          },
          {
            tag_name: "v16.4.6",
            name: "Next.js 16.4.6",
            html_url: "https://github.com/vercel/next.js/releases/tag/v16.4.6",
            draft: false,
            prerelease: false,
            published_at: "2026-11-09T20:33:38Z",
          },
          {
            tag_name: "v16.4.7-draft",
            name: "Draft",
            html_url: "https://github.com/vercel/next.js/releases/tag/v16.4.7-draft",
            draft: true,
            prerelease: false,
            published_at: "2026-11-10T00:00:00Z",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    const stable = await fetchStableGithubReleasesFallback("vercel", "next.js", {
      maxItems: 5,
      lookupFn: publicLookup,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(stable).toEqual([
      {
        url: "https://github.com/vercel/next.js/releases/tag/v16.4.6",
        title: "Next.js 16.4.6",
        publishedAt: "2026-11-09T20:33:38.000Z",
      },
    ]);
  });
});
