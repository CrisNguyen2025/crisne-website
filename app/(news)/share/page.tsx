import type { Viewport } from "next";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { buttonVariants } from "@/components/ui/button";
import { isOwnerEmail } from "@/lib/auth/owner-access";
import { NEWS_PATH } from "@/lib/news/paths";
import { cn } from "@/lib/utils";
import { ShareTargetClient } from "@/components/news/ShareTargetClient";

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#07080C" },
    { media: "(prefers-color-scheme: light)", color: "#07080C" },
  ],
};

function isDevOwnerBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEV_OWNER_BYPASS === "true";
}

const MAX_SHARE_URL_LENGTH = 2048;

function isSafeHttpUrl(raw: string): boolean {
  if (raw.length > MAX_SHARE_URL_LENGTH) return false;
  try {
    const parsed = new URL(raw);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

/** Extract the first plausible http/https URL from a string (handles "Check this out: https://...") */
function extractUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (isSafeHttpUrl(trimmed)) {
    return trimmed;
  }
  const match = trimmed.match(/https?:\/\/[^\s]+/);
  if (match && isSafeHttpUrl(match[0])) {
    return match[0];
  }
  return null;
}

interface SharePageProps {
  searchParams: Promise<{
    url?: string;
    title?: string;
    text?: string;
  }>;
}

async function buildShareCallbackUrl(
  searchParams: SharePageProps["searchParams"]
): Promise<string> {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.url) qs.set("url", sp.url);
  if (sp.title) qs.set("title", sp.title);
  if (sp.text) qs.set("text", sp.text);
  const qsStr = qs.toString();
  return qsStr ? `/share?${qsStr}` : "/share";
}

async function ensureShareOwnerAccess(
  searchParams: SharePageProps["searchParams"]
): Promise<void> {
  if (isDevOwnerBypass()) return;
  const session = await auth();
  if (session?.user?.email && isOwnerEmail(session.user.email)) return;
  const callbackUrl = await buildShareCallbackUrl(searchParams);
  redirect(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
}

export default async function SharePage({ searchParams }: SharePageProps) {
  await ensureShareOwnerAccess(searchParams);

  const sp = await searchParams;

  // Resolve URL: prefer explicit `url` param, fall back to `text` (some apps embed URL in text)
  const resolvedUrl = extractUrl(sp.url) ?? extractUrl(sp.text);

  if (!resolvedUrl) {
    // No URL found — show clean CGent Brand fallback matching ShareTargetClient
    return (
      <div className="share-brand-surface flex min-h-dvh flex-col justify-between bg-background text-foreground">
        <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-5">
          <div aria-hidden="true" className="share-dot-matrix pointer-events-none absolute inset-0" />
          <div className="share-medallion share-medallion-error relative flex size-24 items-center justify-center rounded-full border border-destructive/40">
            <AlertCircle className="size-10 text-destructive" aria-hidden="true" />
          </div>
          <div className="relative mt-6 max-w-xs text-center">
            <p className="text-xs font-semibold uppercase text-destructive">Liên kết trống</p>
            <h1 className="mt-1.5 font-news-brand text-2xl font-semibold italic leading-tight text-balance text-foreground">
              Không tìm thấy URL
            </h1>
            <p className="mt-1.5 text-sm text-pretty text-muted-foreground">
              Share target không nhận được link hợp lệ. Hãy dán URL thủ công tại trang News.
            </p>
          </div>
        </div>

        <div className="mx-auto w-full max-w-md px-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-8">
          <section className="share-glass-dock relative overflow-hidden rounded-3xl border border-border p-4 backdrop-blur-md">
            <div aria-hidden="true" className="share-dock-hairline share-dock-hairline-error" />
            <Link
              href={NEWS_PATH}
              className={cn(
                buttonVariants({ variant: "default" }),
                "h-11 w-full rounded-2xl text-sm font-semibold"
              )}
            >
              Về News
            </Link>
          </section>
        </div>
      </div>
    );
  }

  return <ShareTargetClient url={resolvedUrl} title={sp.title} text={sp.text} />;
}
