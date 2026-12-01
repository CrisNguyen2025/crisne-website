import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

function publicPathFromUrl(url: string): string {
  const pathname = url.split("?")[0] ?? "";
  return path.join(process.cwd(), "public", pathname.replace(/^\/+/, ""));
}

describe("PWA manifest & icon assets", () => {
  it("declares start_url, id, scope and cache-busted any/maskable icons backed by real files in public/", () => {
    const m = manifest();
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/news");
    expect(m.scope).toBe("/");
    expect(m.background_color).toBe("#ffffff");
    expect(m.theme_color).toBe("#ffffff");

    const icons = m.icons ?? [];
    expect(icons.length).toBeGreaterThanOrEqual(3);
    expect(icons.some((icon) => icon.purpose === "any" && icon.sizes === "192x192")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "any" && icon.sizes === "512x512")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "maskable" && icon.sizes === "512x512")).toBe(true);

    for (const icon of icons) {
      expect(icon.src).toContain("?v=3");
      expect(existsSync(publicPathFromUrl(icon.src))).toBe(true);
    }

    for (const shortcut of m.shortcuts ?? []) {
      for (const icon of shortcut.icons ?? []) {
        expect(icon.src).toContain("?v=3");
        expect(existsSync(publicPathFromUrl(icon.src))).toBe(true);
      }
    }
  });

  it("posts the share target to /share/quick so the service worker can answer it", () => {
    const shareTarget = manifest().share_target;
    expect(shareTarget).toMatchObject({
      action: "/share/quick",
      method: "POST",
      enctype: "multipart/form-data",
      params: { url: "url", title: "title", text: "text" },
    });
  });

  it("keeps app/icon.png and public/apple-icon.png without duplicate public/icon.png", () => {
    expect(existsSync(path.join(process.cwd(), "app", "icon.png"))).toBe(true);
    expect(existsSync(path.join(process.cwd(), "public", "apple-icon.png"))).toBe(true);
    expect(existsSync(path.join(process.cwd(), "public", "icon.png"))).toBe(false);
  });
});
