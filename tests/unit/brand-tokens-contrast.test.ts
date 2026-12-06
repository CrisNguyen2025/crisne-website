import { describe, expect, it } from "vitest";
import { BRAND_TOKENS, contrastRatio } from "@/lib/design/brand-tokens";
import {
  CHAT_COLORS,
  CHAT_COLORS_DARK,
  getWidgetThemeVars,
} from "@/roadmap-rag-assistant/sdk/typescript/src/react/tokens";

describe("Brand & Cbot token WCAG contrast invariants", () => {
  it("meets WCAG AA (>= 4.5:1) for light and dark editorial text and muted foregrounds", () => {
    expect(contrastRatio(BRAND_TOKENS.textLight, BRAND_TOKENS.surfaceLight)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(BRAND_TOKENS.mutedLight, BRAND_TOKENS.surfaceLight)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(BRAND_TOKENS.accentLight, BRAND_TOKENS.surfaceLight)).toBeGreaterThanOrEqual(4.5);

    expect(contrastRatio(BRAND_TOKENS.textDark, BRAND_TOKENS.surfaceDark)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(BRAND_TOKENS.mutedDark, BRAND_TOKENS.cardDark)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(BRAND_TOKENS.accentDark, BRAND_TOKENS.cardDark)).toBeGreaterThanOrEqual(4.5);
  });

  it("provides --abot-* light and dark token pairs meeting WCAG AA without clobbering host --background", () => {
    expect(contrastRatio(CHAT_COLORS.text, CHAT_COLORS.bg)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(CHAT_COLORS.textSubtle, CHAT_COLORS.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_COLORS.textMuted, CHAT_COLORS.surface)).toBeGreaterThanOrEqual(5.5);

    expect(contrastRatio(CHAT_COLORS_DARK.text, CHAT_COLORS_DARK.bg)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(CHAT_COLORS_DARK.textSubtle, CHAT_COLORS_DARK.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(CHAT_COLORS_DARK.accent, CHAT_COLORS_DARK.bg)).toBeGreaterThanOrEqual(4.5);

    const lightVars = getWidgetThemeVars(false) as Record<string, string>;
    const darkVars = getWidgetThemeVars(true) as Record<string, string>;
    expect(lightVars["--abot-bg"]).toBe("#FFFFFF");
    expect(darkVars["--abot-bg"]).toBe("#141416");
    expect(darkVars.colorScheme).toBe("dark");
    expect(lightVars["--background"]).toBeUndefined();
    expect(darkVars["--background"]).toBeUndefined();
  });
});
