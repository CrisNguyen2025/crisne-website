import { gunzipSync, gzipSync } from "zlib";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireWriteAccess } from "@/lib/auth/write-access";
import {
  getRagEmbeddingCacheGzip,
  isPrivateR2Configured,
  putRagEmbeddingCacheGzip,
} from "@/lib/r2-private";

export const dynamic = "force-dynamic";

const SHA1_KEY_RE = /^[a-f0-9]{40}$/;
const MAX_CACHE_ENTRIES = 15_000;
const MAX_VECTOR_DIM = 4_096;

const EmbeddingCachePayloadSchema = z.object({
  vectors: z
    .record(
      z.string().regex(SHA1_KEY_RE, "Cache key must be a 40-char lowercase SHA-1 hex digest"),
      z.array(z.number().finite()).min(1).max(MAX_VECTOR_DIM)
    )
    .refine((obj) => Object.keys(obj).length <= MAX_CACHE_ENTRIES, {
      message: `Embedding cache exceeds max ${MAX_CACHE_ENTRIES} entries`,
    }),
});

export async function GET(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  if (!isPrivateR2Configured()) {
    return NextResponse.json({ configured: false, count: 0, vectors: {} });
  }

  try {
    const rawGzip = await getRagEmbeddingCacheGzip();
    if (!rawGzip) {
      return NextResponse.json({ configured: true, count: 0, vectors: {} });
    }
    const jsonText = gunzipSync(rawGzip).toString("utf8");
    const parsed = EmbeddingCachePayloadSchema.safeParse(JSON.parse(jsonText));
    if (!parsed.success) {
      return NextResponse.json({ configured: true, count: 0, vectors: {} });
    }
    const vectors = parsed.data.vectors;
    return NextResponse.json({
      configured: true,
      count: Object.keys(vectors).length,
      vectors,
    });
  } catch (error) {
    console.error("[GET /api/v1/roadmaps/embedding-cache] error:", error);
    return NextResponse.json({ error: "Failed to read embedding cache" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const denied = await requireWriteAccess(req);
  if (denied) return denied;

  let rawJson: unknown;
  try {
    const contentEncoding = req.headers.get("content-encoding")?.toLowerCase() ?? "";
    if (contentEncoding === "gzip") {
      const compressed = Buffer.from(await req.arrayBuffer());
      rawJson = JSON.parse(gunzipSync(compressed).toString("utf8"));
    } else {
      rawJson = await req.json();
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON or gzip payload" }, { status: 400 });
  }

  const parsed = EmbeddingCachePayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  if (!isPrivateR2Configured()) {
    return NextResponse.json({ configured: false, stored: false, count: 0 });
  }

  try {
    const existingGzip = await getRagEmbeddingCacheGzip();
    let mergedVectors: Record<string, number[]> = {};
    if (existingGzip) {
      try {
        const existingParsed = EmbeddingCachePayloadSchema.safeParse(
          JSON.parse(gunzipSync(existingGzip).toString("utf8"))
        );
        if (existingParsed.success) {
          mergedVectors = existingParsed.data.vectors;
        }
      } catch {
        mergedVectors = {};
      }
    }

    const combined = { ...mergedVectors, ...parsed.data.vectors };
    const entries = Object.entries(combined).slice(-MAX_CACHE_ENTRIES);
    const boundedVectors = Object.fromEntries(entries);
    const gzipped = gzipSync(Buffer.from(JSON.stringify({ vectors: boundedVectors }), "utf8"));
    const key = await putRagEmbeddingCacheGzip(gzipped);

    return NextResponse.json({
      configured: true,
      stored: Boolean(key),
      count: entries.length,
    });
  } catch (error) {
    console.error("[PUT /api/v1/roadmaps/embedding-cache] error:", error);
    return NextResponse.json({ error: "Failed to persist embedding cache" }, { status: 500 });
  }
}
