import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;

function resolvePrivateBucketName(): string {
  // Never fall back to the public R2_BUCKET_NAME: extracted article snapshots are private.
  return (process.env.R2_PRIVATE_BUCKET_NAME ?? "").trim();
}

export function isPrivateR2Configured(): boolean {
  return Boolean(
    R2_ACCOUNT_ID &&
      R2_ACCESS_KEY_ID &&
      R2_SECRET_ACCESS_KEY &&
      resolvePrivateBucketName()
  );
}

let cachedClient: S3Client | null = null;
let cachedEndpoint = "";

function getPrivateR2Client(): S3Client | null {
  if (!isPrivateR2Configured()) return null;
  const endpoint = `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  if (!cachedClient || cachedEndpoint !== endpoint) {
    cachedEndpoint = endpoint;
    cachedClient = new S3Client({
      region: "auto",
      endpoint,
      credentials: {
        accessKeyId: R2_ACCESS_KEY_ID!,
        secretAccessKey: R2_SECRET_ACCESS_KEY!,
      },
    });
  }
  return cachedClient;
}

const MAX_RAW_SNAPSHOT_CHARS = 120_000;
const MAX_SIGNAL_CHANNEL_CHARS = 60_000;

export interface RawSignalBundle {
  caption?: string;
  articleOrCaptions?: string;
  whisperTranscript?: string;
  visionSlides?: string;
  updatedAt: string;
}

function cleanChannelText(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, MAX_SIGNAL_CHANNEL_CHARS) : undefined;
}

export function composeRawTextFromSignals(bundle: Partial<RawSignalBundle>): string {
  const sections: string[] = [];
  if (bundle.caption?.trim()) {
    sections.push(`[CAPTION]:\n${bundle.caption.trim()}`);
  }
  if (bundle.articleOrCaptions?.trim()) {
    sections.push(`[CONTENT / SUBTITLES]:\n${bundle.articleOrCaptions.trim()}`);
  }
  if (bundle.whisperTranscript?.trim()) {
    sections.push(`[AUDIO TRANSCRIPT]:\n${bundle.whisperTranscript.trim()}`);
  }
  if (bundle.visionSlides?.trim()) {
    sections.push(`[VISUAL SLIDES / SCREEN]:\n${bundle.visionSlides.trim()}`);
  }
  return sections.join("\n\n").slice(0, MAX_RAW_SNAPSHOT_CHARS);
}

export async function putNewsRawText(newsItemId: string, rawText: string): Promise<string | null> {
  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  const normalized = rawText.trim().slice(0, MAX_RAW_SNAPSHOT_CHARS);
  if (!client || !bucket || !normalized) return null;

  const key = `news-raw/${newsItemId}.txt`;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: normalized,
      ContentType: "text/plain; charset=utf-8",
    })
  );
  return key;
}

/**
 * Copies a NewsItem's extracted text snapshot into an immutable `provenance-raw/<newsItemId>.txt`
 * key when private R2 is configured, so future NewsItem purges never break Provenance audit trails.
 * Falls back to `sourceKey` when private R2 is not configured (local dev/tests).
 */
export async function copyNewsSnapshotForProvenance(
  newsItemId: string,
  sourceKey: string | null | undefined
): Promise<string | null> {
  const trimmedKey = sourceKey?.trim() || "";
  if (!trimmedKey) return null;

  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  if (!client || !bucket) return trimmedKey;

  try {
    const rawText = await getNewsRawText(trimmedKey);
    if (!rawText) return trimmedKey;
    const destKey = `provenance-raw/${newsItemId}.txt`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: destKey,
        Body: rawText.slice(0, MAX_RAW_SNAPSHOT_CHARS),
        ContentType: "text/plain; charset=utf-8",
      })
    );
    return destKey;
  } catch (error) {
    console.warn("[r2-private] Failed to copy provenance snapshot, keeping source key:", error);
    return trimmedKey;
  }
}

export async function getNewsRawText(key: string | null | undefined): Promise<string | null> {
  if (!key) return null;
  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  if (!client || !bucket) return null;

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
    if (!res.Body) return null;
    const text = await res.Body.transformToString("utf-8");
    return text.trim() || null;
  } catch (error) {
    const errName =
      error && typeof error === "object" && "name" in error
        ? String((error as { name: unknown }).name)
        : "";
    if (errName === "NoSuchKey") return null;
    throw error;
  }
}

export async function getNewsSignalBundle(newsItemId: string): Promise<RawSignalBundle | null> {
  const raw = await getNewsRawText(`news-raw/${newsItemId}.signals.json`);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    return {
      ...(typeof obj.caption === "string" && obj.caption.trim() ? { caption: obj.caption.trim() } : {}),
      ...(typeof obj.articleOrCaptions === "string" && obj.articleOrCaptions.trim()
        ? { articleOrCaptions: obj.articleOrCaptions.trim() }
        : {}),
      ...(typeof obj.whisperTranscript === "string" && obj.whisperTranscript.trim()
        ? { whisperTranscript: obj.whisperTranscript.trim() }
        : {}),
      ...(typeof obj.visionSlides === "string" && obj.visionSlides.trim()
        ? { visionSlides: obj.visionSlides.trim() }
        : {}),
      updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function mergeNewsSignalBundle(
  newsItemId: string,
  incoming: {
    caption?: string | null;
    articleOrCaptions?: string | null;
    whisperTranscript?: string | null;
    visionSlides?: string | null;
  }
): Promise<{ bundleKey: string | null; textKey: string | null; bundle: RawSignalBundle }> {
  const existing = await getNewsSignalBundle(newsItemId);
  const merged: RawSignalBundle = {
    ...(existing ?? {}),
    ...(cleanChannelText(incoming.caption) ? { caption: cleanChannelText(incoming.caption) } : {}),
    ...(cleanChannelText(incoming.articleOrCaptions)
      ? { articleOrCaptions: cleanChannelText(incoming.articleOrCaptions) }
      : {}),
    ...(cleanChannelText(incoming.whisperTranscript)
      ? { whisperTranscript: cleanChannelText(incoming.whisperTranscript) }
      : {}),
    ...(cleanChannelText(incoming.visionSlides)
      ? { visionSlides: cleanChannelText(incoming.visionSlides) }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  if (!client || !bucket) {
    return { bundleKey: null, textKey: null, bundle: merged };
  }

  const bundleKey = `news-raw/${newsItemId}.signals.json`;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: bundleKey,
      Body: JSON.stringify(merged),
      ContentType: "application/json; charset=utf-8",
    })
  );

  const composed = composeRawTextFromSignals(merged);
  const textKey = composed ? await putNewsRawText(newsItemId, composed) : null;
  return { bundleKey, textKey, bundle: merged };
}

export const RAG_EMBEDDING_CACHE_R2_KEY = "rag-cache/embedding-cache-v1.json.gz";

export async function putRagEmbeddingCacheGzip(payload: Uint8Array): Promise<string | null> {
  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  if (!client || !bucket || payload.byteLength === 0) return null;

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: RAG_EMBEDDING_CACHE_R2_KEY,
      Body: payload,
      ContentType: "application/gzip",
    })
  );
  return RAG_EMBEDDING_CACHE_R2_KEY;
}

export async function getRagEmbeddingCacheGzip(): Promise<Buffer | null> {
  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  if (!client || !bucket) return null;

  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: RAG_EMBEDDING_CACHE_R2_KEY,
      })
    );
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    return bytes.byteLength > 0 ? Buffer.from(bytes) : null;
  } catch (error) {
    const errName =
      error && typeof error === "object" && "name" in error
        ? String((error as { name: unknown }).name)
        : "";
    if (errName === "NoSuchKey") return null;
    throw error;
  }
}

export async function deleteNewsPrivateSnapshots(newsItemIds: string[]): Promise<number> {
  const uniqueIds = Array.from(new Set(newsItemIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;

  const client = getPrivateR2Client();
  const bucket = resolvePrivateBucketName();
  if (!client || !bucket) return 0;

  const keys = uniqueIds.flatMap((id) => [
    { Key: `news-raw/${id}.txt` },
    { Key: `news-raw/${id}.signals.json` },
  ]);

  let deleted = 0;
  for (let offset = 0; offset < keys.length; offset += 1000) {
    const chunk = keys.slice(offset, offset + 1000);
    try {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: chunk, Quiet: true },
        })
      );
      deleted += chunk.length;
    } catch (error) {
      console.warn("[r2-private] Failed to delete private news snapshots:", error);
    }
  }
  return deleted;
}
