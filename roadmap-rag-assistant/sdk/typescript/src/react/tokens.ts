import React, { useEffect, useState } from "react";

/**
 * Abot / Cbot Design System Tokens
 * Namespaced under `--abot-*` (with `--chat-*` / `--bg` aliases for internal SDK components)
 * so embedding never overrides the host app's `--background` / `--foreground` / `--primary`.
 */

export const CHAT_COLORS = {
  bg: "#FFFFFF",
  surface: "#F4F3F0",
  surfaceHover: "#ECEAE5",

  border: "#E6E4DF",
  borderFocus: "#D6D3CC",
  borderDanger: "rgba(180, 35, 24, 0.2)",

  text: "#1F1E1C",
  textSecondary: "#4D4B46",
  textMuted: "#5E5B55",
  textSubtle: "#75716A",
  textPlaceholder: "#75716A",

  accent: "#C2410C",
  accentHover: "#9A3412",
  accentSoft: "#FBEDE5",

  success: "#3F7D58",
  successSoft: "#E6F1EA",
  danger: "#B42318",
  dangerSoft: "#FBEDE5",
  warning: "#B54708",
} as const;

export const CHAT_COLORS_DARK = {
  bg: "#141416",
  surface: "#1D1D21",
  surfaceHover: "#27272D",

  border: "#2E2E36",
  borderFocus: "#3F3F4A",
  borderDanger: "rgba(248, 113, 113, 0.28)",

  text: "#F5F5F7",
  textSecondary: "#D1D1D6",
  textMuted: "#B0B0B8",
  textSubtle: "#9A9AA4",
  textPlaceholder: "#9A9AA4",

  accent: "#FB923C",
  accentHover: "#FDBA74",
  accentSoft: "#2E1D12",

  success: "#4ADE80",
  successSoft: "#14291E",
  danger: "#F87171",
  dangerSoft: "#2D1618",
  warning: "#FBBF24",
} as const;

export function getWidgetThemeVars(isDark = false): React.CSSProperties {
  const palette = isDark ? CHAT_COLORS_DARK : CHAT_COLORS;
  return {
    colorScheme: isDark ? "dark" : "light",
    ...({
      "--abot-bg": palette.bg,
      "--abot-surface": palette.surface,
      "--abot-surface-hover": palette.surfaceHover,
      "--abot-border": palette.border,
      "--abot-text": palette.text,
      "--abot-text-secondary": palette.textSecondary,
      "--abot-text-muted": palette.textMuted,
      "--abot-text-subtle": palette.textSubtle,
      "--abot-accent": palette.accent,
      "--abot-accent-soft": palette.accentSoft,
      "--abot-success": palette.success,
      "--abot-warning": palette.warning,
      "--abot-danger": palette.danger,
      // Scoped widget-internal aliases (never clobbering host --background / --primary)
      "--bg": palette.bg,
      "--surface": palette.surface,
      "--border": palette.border,
      "--text": palette.text,
      "--text-muted": palette.textMuted,
      "--accent": palette.accent,
      "--accent-soft": palette.accentSoft,
      "--success": palette.success,
      "--danger": palette.danger,
      "--chat-text": palette.text,
      "--chat-text-secondary": palette.textSecondary,
      "--chat-text-muted": palette.textMuted,
      "--chat-text-subtle": palette.textSubtle,
      "--chat-surface": palette.surface,
      "--chat-border": palette.border,
      "--chat-accent": palette.accent,
      "--chat-success": palette.success,
      "--chat-warning": palette.warning,
      "--chat-danger": palette.danger,
    } as React.CSSProperties),
  };
}

export const WIDGET_THEME_VARS: React.CSSProperties = getWidgetThemeVars(false);

export function useHostDarkMode(): boolean {
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === "undefined") return false;
    return document.documentElement.classList.contains("dark");
  });

  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}
