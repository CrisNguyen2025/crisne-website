import { prisma } from "@/lib/prisma";
import { maskPII } from "@/lib/ai/pii-mask";
import { GMAIL_PROVIDER, parseGmailConfigJson } from "@/lib/connectors/schemas";
import { queryConnectedGmail } from "@/lib/connectors/gmail-service";
import type { SanitizedGmailMessage } from "@/lib/connectors/schemas";
import { putNewsRawText } from "@/lib/r2-private";
import { buildNewsSearchText, normalizeTitleForCompare } from "./dedupe";
import {
  buildBaseNewsSlug,
  isEligibleNewsTitleForSlug,
  pickUniqueNewsSlug,
} from "./slug";

const SENSITIVE_PHRASES: readonly string[] = [
  "otp",
  "one-time password",
  "2fa",
  "two-factor",
  "verification code",
  "security code",
  "passcode",
  "pin code",
  "reset password",
  "reset your password",
  "password reset",
  "security alert",
  "suspicious login",
  "suspicious sign-in",
  "unrecognized device",
  "invoice",
  "receipt",
  "billing statement",
  "payment received",
  "payment failed",
  "payment confirmation",
  "transaction alert",
  "bank transfer",
  "wire transfer",
  "order confirmation",
  "ma otp",
  "ma xac nhan",
  "ma xac minh",
  "ma bao mat",
  "dat lai mat khau",
  "canh bao bao mat",
  "dang nhap bat thuong",
  "hoa don",
  "bien lai",
  "giao dich ngan hang",
  "chuyen khoan",
  "bien dong so du",
  "thanh toan",
];

function foldVietnameseBasic(text: string): string {
  return text
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Fail-closed sensitivity guard blocking OTP/2FA, password reset, security alert,
 * invoice/receipt, and banking emails before storing anything in News or R2.
 */
export function isSensitiveNewsletterEmail(subject: string, snippet: string): boolean {
  const folded = foldVietnameseBasic(`${subject} ${snippet}`).toLowerCase();
  const padded = ` ${folded.replace(/[^a-z0-9-]+/g, " ")} `;
  return SENSITIVE_PHRASES.some((phrase) => padded.includes(` ${phrase} `));
}

function extractSenderDomain(fromHeader: string): string {
  const atIndex = fromHeader.lastIndexOf("@");
  if (atIndex < 0) return "mail.google.com";
  const tail = fromHeader.slice(atIndex + 1).trim();
  const cleanHost = tail.split(/[\s>,"';]/)[0]?.toLowerCase() ?? "";
  return cleanHost.includes(".") ? cleanHost : "mail.google.com";
}

function extractSenderLabel(fromHeader: string): string | null {
  const lt = fromHeader.indexOf("<");
  let withoutAngle = fromHeader;
  if (lt >= 0) {
    const gt = fromHeader.indexOf(">", lt);
    withoutAngle =
      gt > lt ? `${fromHeader.slice(0, lt)} ${fromHeader.slice(gt + 1)}` : fromHeader.slice(0, lt);
  }
  const clean = withoutAngle.replaceAll('"', "").replaceAll("'", "").trim();
  if (!clean) return null;
  return maskPII(clean).slice(0, 100);
}

function buildNewsletterGmailQuery(senders: readonly string[]): string {
  const cleanSenders = senders
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && !/[\s"()]/.test(s))
    .slice(0, 20);
  if (cleanSenders.length === 0) {
    return "newer_than:7d";
  }
  const fromExpr = cleanSenders.map((s) => `from:${s}`).join(" OR ");
  return `(${fromExpr}) newer_than:7d`;
}

function parseOptionalEmailDate(rawDate: string): Date | null {
  if (!rawDate.trim()) return null;
  const parsed = new Date(rawDate);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

interface NewsletterCandidate {
  id: string;
  canonicalUrl: string;
  domain: string;
  title: string;
  author: string | null;
  tldr: string | null;
  rawBody: string;
  baseSlug: string | null;
  publishedAt: Date | null;
}

function partitionGmailMessages(
  messages: readonly SanitizedGmailMessage[],
  existingUrls: Set<string>
): {
  candidates: NewsletterCandidate[];
  skippedDuplicateCount: number;
  skippedSensitiveCount: number;
} {
  const candidates: NewsletterCandidate[] = [];
  let skippedDuplicateCount = 0;
  let skippedSensitiveCount = 0;

  for (const msg of messages) {
    if (isSensitiveNewsletterEmail(msg.subject, msg.snippet)) {
      skippedSensitiveCount += 1;
      continue;
    }

    const canonicalUrl = `gmail://message/${msg.id}`;
    if (existingUrls.has(canonicalUrl)) {
      skippedDuplicateCount += 1;
      continue;
    }
    existingUrls.add(canonicalUrl);

    const title = (maskPII(msg.subject || "Gmail Newsletter").trim() || "Gmail Newsletter").slice(
      0,
      240
    );
    const domain = extractSenderDomain(msg.from);
    const author = extractSenderLabel(msg.from);
    const tldr = msg.snippet.trim() ? maskPII(msg.snippet.trim()).slice(0, 360) : null;
    const rawBody = maskPII((msg.body || msg.snippet || title).trim()).slice(0, 24_000);
    const baseSlug = isEligibleNewsTitleForSlug(title)
      ? buildBaseNewsSlug(title, domain)
      : null;

    candidates.push({
      id: globalThis.crypto.randomUUID(),
      canonicalUrl,
      domain,
      title,
      author,
      tldr,
      rawBody,
      baseSlug,
      publishedAt: parseOptionalEmailDate(msg.date),
    });
  }

  return { candidates, skippedDuplicateCount, skippedSensitiveCount };
}

async function resolveUsedNewsSlugs(candidates: readonly NewsletterCandidate[]): Promise<Set<string>> {
  const baseSlugs = Array.from(
    new Set(candidates.map((c) => c.baseSlug).filter((s): s is string => Boolean(s)))
  );
  if (baseSlugs.length === 0) return new Set<string>();

  const rows = await prisma.newsItem.findMany({
    where: {
      OR: baseSlugs.map((base) => ({ slug: { startsWith: base } })),
    },
    select: { slug: true },
  });
  return new Set(
    rows
      .map((r) => r.slug)
      .filter((s): s is string => typeof s === "string" && s.length > 0)
  );
}

export interface SyncGmailNewslettersResult {
  syncedCount: number;
  skippedDuplicateCount: number;
  skippedSensitiveCount: number;
}

/**
 * Pulls opt-in Owner Gmail newsletters into `/news` Inbox (`origin="gmail"`) with 0 server LLM calls.
 * Fails closed unless `newsletterEnabled=true` and at least one sender or label allowlist is configured.
 */
export async function syncGmailNewslettersToNews(options?: {
  maxItems?: number;
}): Promise<SyncGmailNewslettersResult> {
  const connector = await prisma.ownerConnector.findUnique({
    where: { provider: GMAIL_PROVIDER },
    select: { status: true, configJson: true },
  });
  if (!connector || connector.status === "expired") {
    throw new Error("Gmail Connector chưa sẵn sàng hoặc phiên đăng nhập đã hết hạn.");
  }

  const config = parseGmailConfigJson(connector.configJson);
  const senders = config.newsletterSenders ?? [];
  const labelIds = config.newsletterLabelIds ?? [];
  if (!config.newsletterEnabled || (senders.length === 0 && labelIds.length === 0)) {
    throw new Error(
      "Đồng bộ Gmail Newsletter đang tắt hoặc chưa cấu hình danh sách nguồn/nhãn (newsletterEnabled)."
    );
  }

  const maxResults = Math.min(10, Math.max(1, options?.maxItems ?? 5));
  const gmailResult = await queryConnectedGmail({
    query: buildNewsletterGmailQuery(senders),
    maxResults,
    allowedLabelIdsOverride: labelIds,
  });

  if (gmailResult.messages.length === 0) {
    return { syncedCount: 0, skippedDuplicateCount: 0, skippedSensitiveCount: 0 };
  }

  const candidateUrls = gmailResult.messages.map((m) => `gmail://message/${m.id}`);
  const existingRows = await prisma.newsItem.findMany({
    where: { canonicalUrl: { in: candidateUrls } },
    select: { canonicalUrl: true },
  });
  const existingUrls = new Set(existingRows.map((r) => r.canonicalUrl));

  const { candidates, skippedDuplicateCount, skippedSensitiveCount } =
    partitionGmailMessages(gmailResult.messages, existingUrls);
  if (candidates.length === 0) {
    return { syncedCount: 0, skippedDuplicateCount, skippedSensitiveCount };
  }

  const [usedSlugs, r2Keys] = await Promise.all([
    resolveUsedNewsSlugs(candidates),
    Promise.all(
      candidates.map((c) =>
        c.rawBody ? putNewsRawText(c.id, c.rawBody).catch(() => null) : Promise.resolve(null)
      )
    ),
  ]);

  const now = new Date();
  const data = candidates.map((c, idx) => ({
    id: c.id,
    sourceUrl: c.canonicalUrl,
    canonicalUrl: c.canonicalUrl,
    slug: c.baseSlug ? pickUniqueNewsSlug(c.baseSlug, usedSlugs) : null,
    domain: c.domain,
    platform: "article",
    origin: "gmail",
    title: c.title,
    author: c.author,
    tldr: c.tldr,
    takeaways: "[]",
    tags: JSON.stringify(["newsletter"]),
    ingestStatus: "ready",
    reviewStatus: "published",
    readState: "unread",
    extractionMethod: "article",
    normalizedTitle: normalizeTitleForCompare(c.title) || null,
    searchText: buildNewsSearchText({
      title: c.title,
      tldr: c.tldr,
      domain: c.domain,
      author: c.author,
      tags: ["newsletter"],
    }),
    extractedTextR2Key: r2Keys[idx],
    publishedAt: c.publishedAt,
    extractedAt: now,
  }));

  await prisma.newsItem.createMany({ data });
  return {
    syncedCount: data.length,
    skippedDuplicateCount,
    skippedSensitiveCount,
  };
}
