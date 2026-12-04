import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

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
