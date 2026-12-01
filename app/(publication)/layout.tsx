import type { Metadata } from "next";

/**
 * Publication pages (ADR-0022): read by anyone holding the link, so no Owner chrome (sidebar, editor,
 * Roadmap Assistant) and no links back into the private site. Shared by link, never indexed.
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default function PublicationLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="roadmap-theme min-h-dvh bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <span className="font-display text-lg font-semibold">Cris Nguyen</span>
          <span className="text-xs text-muted-foreground">Chia sẻ chỉ đọc</span>
        </div>
      </header>
      <main id="main-content" className="mx-auto max-w-2xl px-4 pb-16 pt-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
