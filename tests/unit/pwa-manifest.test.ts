import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { WELCOME_THEME_COLOR } from "@/components/pwa/pwa-welcome-init";
import { PWA_ICON_VERSION } from "@/lib/pwa/brand-assets";

function publicPathFromUrl(url: string): string {
  const pathname = url.split("?")[0] ?? "";
  return path.join(process.cwd(), "public", pathname.replace(/^\/+/, ""));
}

describe("PWA manifest & icon assets", () => {
  it("declares CGent dark standalone metadata, workspace shortcuts, and versioned icons backed by real files", () => {
    const m = manifest();
    expect(m.name).toBe("CGent");
    expect(m.short_name).toBe("CGent");
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/news");
    expect(m.scope).toBe("/");
    expect(m.background_color).toBe("#07080C");
    expect(m.theme_color).toBe("#ffffff");
    expect(m.background_color).toBe(WELCOME_THEME_COLOR);

    const icons = m.icons ?? [];
    expect(icons.length).toBeGreaterThanOrEqual(3);
    expect(icons.some((icon) => icon.purpose === "any" && icon.sizes === "192x192")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "any" && icon.sizes === "512x512")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "maskable" && icon.sizes === "512x512")).toBe(true);

    for (const icon of icons) {
      expect(icon.src).toContain(`?v=${PWA_ICON_VERSION}`);
      expect(existsSync(publicPathFromUrl(icon.src))).toBe(true);
    }

    const shortcuts = m.shortcuts ?? [];
    expect(shortcuts.map((s) => s.url)).toEqual(["/", "/news", "/news/sources"]);
    for (const shortcut of shortcuts) {
      for (const icon of shortcut.icons ?? []) {
        expect(icon.src).toContain(`?v=${PWA_ICON_VERSION}`);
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
