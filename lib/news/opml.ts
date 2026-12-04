import { type ProcessEntitiesOptions, XMLParser } from "fast-xml-parser";
import type { NewsSourceDto } from "./schemas";

const MAX_OPML_BYTES = 512 * 1024;
const MAX_OPML_FEEDS = 100;

const xmlEntityOptions: ProcessEntitiesOptions & { appliesTo: "external" } = {
  enabled: true,
  maxTotalExpansions: 1000,
  appliesTo: "external",
};

const opmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: true,
  processEntities: xmlEntityOptions,
});

export interface ParsedOpmlFeed {
  name: string;
  feedUrl: string;
  htmlUrl?: string;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function exportSourcesToOpml(sources: NewsSourceDto[]): string {
  const outlines = sources
    .map((src) => {
      const title = escapeXmlAttr(src.name);
      const xmlUrl = escapeXmlAttr(src.feedUrl);
      const htmlUrl = escapeXmlAttr(`https://${src.domain}`);
      return `    <outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlUrl}" htmlUrl="${htmlUrl}" />`;
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>Crisne News Sources</title>",
    "  </head>",
    "  <body>",
    outlines,
    "  </body>",
    "</opml>",
    "",
  ].join("\n");
}

function extractOutlineUrl(rec: Record<string, unknown>): string {
  if (typeof rec["@_xmlUrl"] === "string") return rec["@_xmlUrl"].trim();
  if (typeof rec["@_xmlurl"] === "string") return rec["@_xmlurl"].trim();
  return "";
}

function buildParsedFeedFromOutline(rec: Record<string, unknown>, xmlUrl: string): ParsedOpmlFeed {
  const titleCandidate =
    (typeof rec["@_title"] === "string" && rec["@_title"].trim()) ||
    (typeof rec["@_text"] === "string" && rec["@_text"].trim()) ||
    "";
  let fallbackName = "RSS Feed";
  try {
    fallbackName = new URL(xmlUrl).hostname.replace(/^www\./, "");
  } catch {
    fallbackName = "RSS Feed";
  }
  const htmlUrl =
    typeof rec["@_htmlUrl"] === "string" && rec["@_htmlUrl"].trim()
      ? rec["@_htmlUrl"].trim()
      : undefined;
  return {
    name: (titleCandidate || fallbackName).slice(0, 120),
    feedUrl: xmlUrl,
    ...(htmlUrl ? { htmlUrl } : {}),
  };
}

function collectOutlines(node: unknown, out: ParsedOpmlFeed[], seenUrls: Set<string>): void {
  if (!node || out.length >= MAX_OPML_FEEDS) return;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectOutlines(child, out, seenUrls);
      if (out.length >= MAX_OPML_FEEDS) break;
    }
    return;
  }
  if (typeof node !== "object") return;
  const rec = node as Record<string, unknown>;
  const xmlUrl = extractOutlineUrl(rec);
  if (xmlUrl && !seenUrls.has(xmlUrl)) {
    seenUrls.add(xmlUrl);
    out.push(buildParsedFeedFromOutline(rec, xmlUrl));
  }
  if (rec.outline !== undefined) {
    collectOutlines(rec.outline, out, seenUrls);
  }
}

export function parseOpmlFeeds(rawXml: string): ParsedOpmlFeed[] {
  const xml = rawXml.trim();
  if (!xml) {
    throw new Error("Nội dung OPML đang trống.");
  }
  if (Buffer.byteLength(xml, "utf-8") > MAX_OPML_BYTES) {
    throw new Error("File OPML vượt quá giới hạn 512KB.");
  }
  if (/<!ENTITY/i.test(xml)) {
    throw new Error("File OPML chứa thực thể XML không được phép.");
  }

  const doc = opmlParser.parse(xml) as Record<string, unknown>;
  const opml = doc.opml as Record<string, unknown> | undefined;
  const body = opml?.body as Record<string, unknown> | undefined;
  if (!opml || !body) {
    throw new Error("Không tìm thấy cấu trúc <opml><body> hợp lệ.");
  }

  const feeds: ParsedOpmlFeed[] = [];
  collectOutlines(body.outline, feeds, new Set<string>());
  return feeds;
}
