/**
 * Single source of truth for non-CSS brand hex constants (PWA manifest, viewport themeColor,
 * OG/icon image routes, and WCAG contrast verification).
 */
export const BRAND_TOKENS = {
  splashBg: "#07080C",
  surfaceLight: "#ffffff",
  surfaceDark: "#09090b",
  cardDark: "#141416",
  textLight: "#1d1d1f",
  textDark: "#f5f5f7",
  mutedLight: "#6e6e73",
  mutedDark: "#98989d",
  accentLight: "#0066cc",
  accentDark: "#4da3ff",
  abotLight: {
    bg: "#FFFFFF",
    surface: "#F4F3F0",
    text: "#1F1E1C",
    textMuted: "#5E5B55",
    textSubtle: "#75716A",
    accent: "#C2410C",
  },
  abotDark: {
    bg: "#141416",
    surface: "#1D1D21",
    text: "#F5F5F7",
    textMuted: "#A1A1AA",
    textSubtle: "#8E8E93",
    accent: "#FB923C",
  },
} as const;

function hexToSrgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToSrgb(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
