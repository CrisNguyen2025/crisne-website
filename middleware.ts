import { auth } from "@/auth";
import { NextResponse } from "next/server";
import { hasValidAdminKey, isOwnerEmail } from "@/lib/auth/owner-access";
import { SHARE_QUICK_PATH } from "@/lib/news/paths";
import { PUBLICATION_PATH_PREFIX } from "@/lib/publication/paths";

function isDevOwnerBypass(): boolean {
  return process.env.NODE_ENV === "development" && process.env.DEV_OWNER_BYPASS === "true";
}

function hasBearerToken(authHeader: string | null): boolean {
  if (!authHeader) return false;
  const trimmed = authHeader.trim();
  if (trimmed.length <= 7) return false;
  return trimmed.slice(0, 7).toLowerCase() === "bearer " && trimmed.slice(7).trim().length > 0;
}

function hasCronAuthHeaderOrAgent(req: Request): boolean {
  if (req.headers.get("x-cron-secret")) return true;
  if (hasBearerToken(req.headers.get("authorization"))) return true;
  const userAgent = req.headers.get("user-agent") ?? "";
  return userAgent.startsWith("vercel-cron/");
}

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const isAuthed = isDevOwnerBypass() || (!!req.auth?.user?.email && isOwnerEmail(req.auth.user.email));

  if (pathname === "/login") {
    if (isAuthed) {
      return NextResponse.redirect(new URL("/", req.nextUrl.origin));
    }
    return NextResponse.next();
  }

  // Share target POST fallback only rewrites the form into GET /share?url=..., which stays guarded below.
  // Redirecting it to /login here would drop the POST body and lose the shared link.
  if (pathname === SHARE_QUICK_PATH) {
    return NextResponse.next();
  }

  // Publication link (ADR-0022): the token in /p/<token> is the only read grant, checked by the page.
  // The prefix keeps its trailing slash so /portfolio and /p itself stay guarded.
  if (pathname.startsWith(PUBLICATION_PATH_PREFIX)) {
    return NextResponse.next();
  }

  const isApiRoute = pathname.startsWith("/api/");
  const isCronRoute = pathname === "/api/news/cron";

  if (
    (isApiRoute && hasValidAdminKey(req)) ||
    (isCronRoute && hasCronAuthHeaderOrAgent(req))
  ) {
    return NextResponse.next();
  }

  if (pathname === "/api/roadmap-assistant/health") {
    return NextResponse.next();
  }

  if (!isAuthed) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", req.nextUrl.origin);
    // Preserve query params (critical for /share?url=... PWA share target)
    const callbackUrl =
      req.nextUrl.search ? `${pathname}${req.nextUrl.search}` : pathname;
    loginUrl.searchParams.set("callbackUrl", callbackUrl);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    // manifest.webmanifest and sw.js must stay public: Chrome fetches them without cookies, and a
    // redirect to /login makes the site installable only as a shortcut (no share target on Android)
    "/((?!api/auth|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
