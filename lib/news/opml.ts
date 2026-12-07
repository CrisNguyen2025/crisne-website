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
  folderName?: string;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderRssOutlineLine(src: NewsSourceDto, indent = "    "): string {
  const title = escapeXmlAttr(src.name);
  const xmlUrl = escapeXmlAttr(src.feedUrl);
  const htmlUrl = escapeXmlAttr(`https://${src.domain}`);
  return `${indent}<outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlUrl}" htmlUrl="${htmlUrl}" />`;
}

export function exportSourcesToOpml(
  sources: NewsSourceDto[],
  topicTitlesBySlug?: ReadonlyMap<string, string>
): string {
  const unboundLines: string[] = [];
  const groupedByTopic = new Map<string, NewsSourceDto[]>();

  for (const src of sources) {
    const slug = src.defaultTopicSlug?.trim();
    if (!slug) {
      unboundLines.push(renderRssOutlineLine(src));
      continue;
    }
    const list = groupedByTopic.get(slug) ?? [];
    list.push(src);
    groupedByTopic.set(slug, list);
  }

  const folderBlocks: string[] = [];
  for (const [slug, group] of groupedByTopic.entries()) {
    const rawLabel = topicTitlesBySlug?.get(slug)?.trim() || slug;
    const folderLabel = escapeXmlAttr(rawLabel);
    const children = group.map((src) => renderRssOutlineLine(src, "      ")).join("\n");
    folderBlocks.push(
      `    <outline text="${folderLabel}" title="${folderLabel}">\n${children}\n    </outline>`
    );
  }

  const outlines = [...folderBlocks, ...unboundLines].join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>CGent News Sources</title>",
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

function extractOutlineLabel(rec: Record<string, unknown>): string {
  return (
    (typeof rec["@_title"] === "string" && rec["@_title"].trim()) ||
    (typeof rec["@_text"] === "string" && rec["@_text"].trim()) ||
    ""
  );
}

function buildParsedFeedFromOutline(
  rec: Record<string, unknown>,
  xmlUrl: string,
  folderName?: string
): ParsedOpmlFeed {
  const titleCandidate = extractOutlineLabel(rec);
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
  const normalizedFolder = folderName?.trim();
  return {
    name: (titleCandidate || fallbackName).slice(0, 120),
    feedUrl: xmlUrl,
    ...(htmlUrl ? { htmlUrl } : {}),
    ...(normalizedFolder ? { folderName: normalizedFolder.slice(0, 80) } : {}),
  };
}

function collectOutlines(
  node: unknown,
  out: ParsedOpmlFeed[],
  seenUrls: Set<string>,
  parentFolder?: string
): void {
  if (!node || out.length >= MAX_OPML_FEEDS) return;
  if (Array.isArray(node)) {
    for (const child of node) {
      collectOutlines(child, out, seenUrls, parentFolder);
      if (out.length >= MAX_OPML_FEEDS) break;
    }
    return;
  }
  if (typeof node !== "object") return;
  const rec = node as Record<string, unknown>;
  const xmlUrl = extractOutlineUrl(rec);
  if (xmlUrl && !seenUrls.has(xmlUrl)) {
    seenUrls.add(xmlUrl);
    out.push(buildParsedFeedFromOutline(rec, xmlUrl, parentFolder));
  }
  if (rec.outline !== undefined) {
    const nextFolder = !xmlUrl ? extractOutlineLabel(rec) || parentFolder : parentFolder;
    collectOutlines(rec.outline, out, seenUrls, nextFolder);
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
