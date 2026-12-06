import { gzipSync } from "zlib";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const writeAccessMock = vi.hoisted(() => ({
  requireWriteAccess: vi.fn().mockResolvedValue(null),
}));

const r2PrivateMock = vi.hoisted(() => ({
  isPrivateR2Configured: vi.fn().mockReturnValue(true),
  getRagEmbeddingCacheGzip: vi.fn(),
  putRagEmbeddingCacheGzip: vi.fn(),
}));

vi.mock("@/lib/auth/write-access", () => writeAccessMock);
vi.mock("@/lib/r2-private", () => r2PrivateMock);

import { GET, PUT } from "@/app/api/v1/roadmaps/embedding-cache/route";

const SAMPLE_KEY = "a".repeat(40);
const SAMPLE_KEY_2 = "b".repeat(40);

describe("/api/v1/roadmaps/embedding-cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeAccessMock.requireWriteAccess.mockResolvedValue(null);
    r2PrivateMock.isPrivateR2Configured.mockReturnValue(true);
  });

  it("rejects unauthorized GET and PUT requests with 401", async () => {
    writeAccessMock.requireWriteAccess.mockResolvedValueOnce(
      new Response("Unauthorized", { status: 401 })
    );
    const getRes = await GET(new NextRequest("http://localhost/api/v1/roadmaps/embedding-cache"));
    expect(getRes.status).toBe(401);

    writeAccessMock.requireWriteAccess.mockResolvedValueOnce(
      new Response("Unauthorized", { status: 401 })
    );
    const putRes = await PUT(
      new NextRequest("http://localhost/api/v1/roadmaps/embedding-cache", {
        method: "PUT",
        body: JSON.stringify({ vectors: {} }),
      })
    );
    expect(putRes.status).toBe(401);
  });

  it("rejects non-SHA1 keys or non-numeric vectors with 400", async () => {
    const res = await PUT(
      new NextRequest("http://localhost/api/v1/roadmaps/embedding-cache", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ vectors: { "raw-lesson-text": [0.1, 0.2] } }),
      })
    );
    expect(res.status).toBe(400);
    expect(r2PrivateMock.putRagEmbeddingCacheGzip).not.toHaveBeenCalled();
  });

  it("merges and stores gzipped SHA1 vectors and reads them back", async () => {
    const existingGzip = gzipSync(
      Buffer.from(JSON.stringify({ vectors: { [SAMPLE_KEY]: [0.1, 0.2] } }), "utf8")
    );
    r2PrivateMock.getRagEmbeddingCacheGzip.mockResolvedValueOnce(existingGzip);
    r2PrivateMock.putRagEmbeddingCacheGzip.mockResolvedValueOnce("rag-cache/embedding-cache-v1.json.gz");

    const incomingCompressed = gzipSync(
      Buffer.from(JSON.stringify({ vectors: { [SAMPLE_KEY_2]: [0.3, 0.4] } }), "utf8")
    );
    const putRes = await PUT(
      new NextRequest("http://localhost/api/v1/roadmaps/embedding-cache", {
        method: "PUT",
        headers: { "content-encoding": "gzip" },
        body: incomingCompressed,
      })
    );
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual({ configured: true, stored: true, count: 2 });

    const savedArg = r2PrivateMock.putRagEmbeddingCacheGzip.mock.calls[0][0] as Buffer;
    r2PrivateMock.getRagEmbeddingCacheGzip.mockResolvedValueOnce(savedArg);

    const getRes = await GET(new NextRequest("http://localhost/api/v1/roadmaps/embedding-cache"));
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({
      configured: true,
      count: 2,
      vectors: {
        [SAMPLE_KEY]: [0.1, 0.2],
        [SAMPLE_KEY_2]: [0.3, 0.4],
      },
    });
  });
});
