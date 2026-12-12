// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildThumbPreloadWindow,
  isThumbFailed,
  isThumbReady,
  markThumbFailed,
  markThumbLoaded,
  preloadNewsThumbnails,
  resetThumbnailCacheForTest,
} from "@/lib/news/thumbnail-cache";

interface MockImageInstance {
  src: string;
  decoding: string;
  referrerPolicy: string;
  fetchPriority?: string;
  complete: boolean;
  naturalWidth: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  decode: () => Promise<void>;
}

describe("lib/news/thumbnail-cache", () => {
  const createdImages: MockImageInstance[] = [];
  const OriginalImage = window.Image;

  beforeEach(() => {
    resetThumbnailCacheForTest();
    createdImages.length = 0;

    class FakeImage implements MockImageInstance {
      src = "";
      decoding = "";
      referrerPolicy = "";
      fetchPriority?: string = undefined;
      complete = false;
      naturalWidth = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decode = vi.fn(() => Promise.resolve());
      constructor() {
        createdImages.push(this);
      }
    }
    vi.stubGlobal("Image", FakeImage);
  });

  afterEach(() => {
    vi.stubGlobal("Image", OriginalImage);
    Reflect.deleteProperty(navigator, "connection");
    resetThumbnailCacheForTest();
  });

  it("builds asymmetric [-1, +3] preload window when reading and warms top 3 when browsing list", () => {
    const items = [0, 1, 2, 3, 4, 5, 6].map((n) => ({
      thumbnailUrl: n === 3 ? null : `https://cdn.example.com/thumb-${n}.jpg`,
    }));
    const toSafe = (raw: string) => (raw.startsWith("https://") ? raw : undefined);

    expect(buildThumbPreloadWindow(items, -1, toSafe)).toEqual([
      { url: "https://cdn.example.com/thumb-0.jpg", priority: "low" },
      { url: "https://cdn.example.com/thumb-1.jpg", priority: "low" },
      { url: "https://cdn.example.com/thumb-2.jpg", priority: "low" },
    ]);

    expect(buildThumbPreloadWindow(items, 1, toSafe)).toEqual([
      { url: "https://cdn.example.com/thumb-2.jpg", priority: "high" },
      { url: "https://cdn.example.com/thumb-0.jpg", priority: "high" },
      { url: "https://cdn.example.com/thumb-4.jpg", priority: "low" },
    ]);
  });

  it("limits concurrent preloads to 3, decodes images, sets no-referrer, and marks URLs ready", async () => {
    preloadNewsThumbnails([
      { url: "https://cdn.example.com/a.jpg", priority: "high" },
      { url: "https://cdn.example.com/b.jpg", priority: "high" },
      { url: "https://cdn.example.com/c.jpg", priority: "low" },
      { url: "https://cdn.example.com/d.jpg", priority: "low" },
    ]);

    expect(createdImages).toHaveLength(3);
    expect(createdImages.map((img) => img.src)).toEqual([
      "https://cdn.example.com/a.jpg",
      "https://cdn.example.com/b.jpg",
      "https://cdn.example.com/c.jpg",
    ]);
    expect(createdImages[0].referrerPolicy).toBe("no-referrer");
    expect(createdImages[2].fetchPriority).toBe("low");

    createdImages[0].onload?.();
    await Promise.resolve();
    await Promise.resolve();

    expect(isThumbReady("https://cdn.example.com/a.jpg")).toBe(true);
    expect(createdImages).toHaveLength(4);
    expect(createdImages[3].src).toBe("https://cdn.example.com/d.jpg");
  });

  it("skips background preloads when Save-Data is enabled", () => {
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });

    preloadNewsThumbnails([{ url: "https://cdn.example.com/save.jpg", priority: "high" }]);
    expect(createdImages).toHaveLength(0);
  });

  it("evicts least-recently-used decoded entries past 48 items and tracks failed URLs", () => {
    for (let i = 0; i < 48; i += 1) {
      markThumbLoaded(`https://cdn.example.com/${i}.jpg`);
    }
    // Touch item 0 so item 1 becomes the oldest LRU entry
    expect(isThumbReady("https://cdn.example.com/0.jpg")).toBe(true);
    markThumbLoaded("https://cdn.example.com/48.jpg");

    expect(isThumbReady("https://cdn.example.com/0.jpg")).toBe(true);
    expect(isThumbReady("https://cdn.example.com/1.jpg")).toBe(false);
    expect(isThumbReady("https://cdn.example.com/48.jpg")).toBe(true);

    markThumbFailed("https://cdn.example.com/broken.jpg");
    expect(isThumbFailed("https://cdn.example.com/broken.jpg")).toBe(true);
    preloadNewsThumbnails([{ url: "https://cdn.example.com/broken.jpg", priority: "high" }]);
    expect(createdImages).toHaveLength(0);
  });
});
