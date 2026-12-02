import { describe, expect, it } from "vitest";
import {
  NEWS_UNDATED_ENTRY_LIMIT,
  type ParsedFeedEntry,
  computeFreshnessCutoff,
  selectFreshEntries,
} from "@/lib/news/rss-fetcher";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const now = new Date("2026-12-02T00:30:00Z").getTime();
const daysAgo = (days: number) => new Date(now - days * DAY_MS);

const dated = (id: string, days: number): ParsedFeedEntry => ({
  url: `https://blog.example/${id}`,
  publishedAt: daysAgo(days).toISOString(),
});
const undated = (id: string): ParsedFeedEntry => ({ url: `https://blog.example/${id}` });

describe("computeFreshnessCutoff", () => {
  it("pulls the last 7 days for a never-fetched source", () => {
    expect(computeFreshnessCutoff({ lastFetchedAt: null }, { now })).toBe(now - 7 * DAY_MS);
  });

  it("reaches 48h back past the last pull", () => {
    expect(computeFreshnessCutoff({ lastFetchedAt: daysAgo(1) }, { now })).toBe(
      now - DAY_MS - 48 * HOUR_MS
    );
  });

  it("never reaches past 14 days, even after a long outage", () => {
    expect(computeFreshnessCutoff({ lastFetchedAt: daysAgo(40) }, { now })).toBe(now - 14 * DAY_MS);
  });

  it("lets a manual backfill override the window", () => {
    expect(
      computeFreshnessCutoff({ lastFetchedAt: daysAgo(1) }, { now, backfillDays: 60 })
    ).toBe(now - 60 * DAY_MS);
  });
});

describe("selectFreshEntries", () => {
  const cutoff = now - 7 * DAY_MS;

  it("drops entries published before the cutoff", () => {
    const res = selectFreshEntries([dated("a", 1), dated("b", 6), dated("c", 8), dated("d", 100)], {
      cutoff,
      maxItems: 30,
    });
    expect(res.entries.map((e) => e.url)).toEqual(["https://blog.example/a", "https://blog.example/b"]);
    expect(res).toMatchObject({ skippedStale: 2, skippedOverCap: 0 });
  });

  it("keeps every fresh entry up to the cap and counts the rest", () => {
    const entries = Array.from({ length: 35 }, (_, i) => dated(`p${i}`, i / 10));
    const res = selectFreshEntries(entries, { cutoff, maxItems: 30 });
    expect(res.entries).toHaveLength(30);
    expect(res.entries.at(-1)?.url).toBe("https://blog.example/p29");
    expect(res).toMatchObject({ skippedStale: 0, skippedOverCap: 5 });
  });

  it("keeps undated entries up to their own limit", () => {
    const entries = [dated("fresh", 1), ...Array.from({ length: 12 }, (_, i) => undated(`u${i}`))];
    const res = selectFreshEntries(entries, { cutoff, maxItems: 30 });
    expect(res.entries).toHaveLength(1 + NEWS_UNDATED_ENTRY_LIMIT);
    expect(res.skippedOverCap).toBe(12 - NEWS_UNDATED_ENTRY_LIMIT);
  });

  it("applies a cap smaller than the undated limit to undated entries too", () => {
    const res = selectFreshEntries([undated("u1"), undated("u2"), undated("u3")], { cutoff, maxItems: 2 });
    expect(res.entries).toHaveLength(2);
    expect(res.skippedOverCap).toBe(1);
  });
});
