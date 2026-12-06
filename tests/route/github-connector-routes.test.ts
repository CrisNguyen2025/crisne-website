import "../setup/isolated-test-db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccess = vi.hoisted(() => ({
  requireWriteAccess: vi.fn(),
  hasWriteAccess: vi.fn(),
}));

vi.mock("@/lib/auth/write-access", () => writeAccess);
vi.mock("@/lib/roadmap/rag-reindex", () => ({
  notifyRoadmapChanged: vi.fn(),
  notifyOwnerMemoryChanged: vi.fn(),
  requestRagReindex: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { PATCH as githubConfigPatch } from "@/app/api/v1/connectors/github/config/route";
import { POST as githubDisconnectPost } from "@/app/api/v1/connectors/github/disconnect/route";
import { POST as githubScanPost } from "@/app/api/v1/connectors/github/scan/route";
import { GET as githubStatusGet } from "@/app/api/v1/connectors/github/status/route";
import { GET as roadmapSlugGet } from "@/app/api/v1/roadmaps/[slug]/route";
import { GET as fullExportGet } from "@/app/api/v1/roadmaps/full-export/route";
import { PATCH as itemPatch } from "@/app/api/v1/roadmaps/items/[id]/route";
import {
  parseCargoTomlDeps,
  parseGoModDeps,
  parsePackageJsonDeps,
  parsePyprojectDeps,
} from "@/lib/connectors/github-client";

const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const jsonReq = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

async function cleanDb() {
  await prisma.ownerConnector.deleteMany();
  await prisma.roadmapItem.deleteMany();
  await prisma.roadmap.deleteMany();
}

describe("Phase 5 GitHub Connector routes & FSRS-lite review scheduling", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.stubEnv("CONNECTOR_ENCRYPTION_KEY", TEST_ENC_KEY);
    writeAccess.requireWriteAccess.mockResolvedValue(null);
    writeAccess.hasWriteAccess.mockResolvedValue(true);
    await cleanDb();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await cleanDb();
    await prisma.$disconnect();
  });

  it("blocks unauthorized callers across all 4 GitHub Connector routes", async () => {
    writeAccess.requireWriteAccess.mockResolvedValue(
      new Response("Unauthorized", { status: 401 })
    );

    const responses = await Promise.all([
      githubStatusGet(jsonReq("http://localhost/api/v1/connectors/github/status", "GET")),
      githubConfigPatch(
        jsonReq("http://localhost/api/v1/connectors/github/config", "PATCH", {
          selectedRepos: ["owner/repo"],
        })
      ),
      githubScanPost(jsonReq("http://localhost/api/v1/connectors/github/scan", "POST", {})),
      githubDisconnectPost(
        jsonReq("http://localhost/api/v1/connectors/github/disconnect", "POST")
      ),
    ]);

    expect(responses.map((r) => r.status)).toEqual([401, 401, 401, 401]);
  });

  it("parses package.json, pyproject.toml, Cargo.toml, and go.mod manifests without reading code", () => {
    expect(
      parsePackageJsonDeps(
        JSON.stringify({ dependencies: { next: "16.0.0", zod: "3.23.0" }, devDependencies: { vitest: "5.0.0" } })
      )
    ).toEqual(["next", "zod", "vitest"]);
    expect(parsePyprojectDeps('dependencies = ["fastapi>=0.115", "langgraph[all]~=0.3"]')).toEqual([
      "fastapi",
      "langgraph",
    ]);
    expect(
      parseCargoTomlDeps("[dependencies]\ntokio = { version = \"1\" }\naxum = \"0.8\"\n[profile.release]\nlto = true")
    ).toEqual(["tokio", "axum"]);
    expect(
      parseGoModDeps("module example.com/app\nrequire (\n\tgithub.com/gin-gonic/gin v1.10.0\n)")
    ).toEqual(["github.com/gin-gonic/gin"]);
  });

  it("encrypts PAT, scans only manifest files, and disconnects cleanly", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url === "https://api.github.com/user") {
          return new Response(JSON.stringify({ login: "cris-owner" }), { status: 200 });
        }
        if (url.endsWith("/contents/package.json")) {
          return new Response(
            JSON.stringify({ dependencies: { next: "16.2.0", "@prisma/client": "5.22.0" } }),
            { status: 200 }
          );
        }
        if (url.endsWith("/contents/pyproject.toml")) {
          return new Response('dependencies = ["fastapi>=0.115", "pydantic>=2.0"]', { status: 200 });
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const cfgRes = await githubConfigPatch(
      jsonReq("http://localhost/api/v1/connectors/github/config", "PATCH", {
        personalAccessToken: "github_pat_secret_123456",
        selectedRepos: ["cris/cgent-app"],
      })
    );
    expect(cfgRes.status).toBe(200);
    const cfgBody = await cfgRes.json();
    expect(cfgBody.connected).toBe(true);
    expect(cfgBody.accountLogin).toBe("cris-owner");
    expect(JSON.stringify(cfgBody)).not.toContain("github_pat_secret_123456");

    const dbRow = await prisma.ownerConnector.findUnique({ where: { provider: "github" } });
    expect(dbRow?.encryptedAccessToken).not.toContain("github_pat_secret_123456");

    const scanRes = await githubScanPost(
      jsonReq("http://localhost/api/v1/connectors/github/scan", "POST", {})
    );
    expect(scanRes.status).toBe(200);
    const scanBody = await scanRes.json();
    expect(scanBody.detectedTech).toEqual(
      expect.arrayContaining(["Next.js", "Prisma", "FastAPI", "Pydantic"])
    );
    expect(
      requestedUrls.every(
        (u) =>
          u === "https://api.github.com/user" ||
          /\/contents\/(?:package\.json|pyproject\.toml|Cargo\.toml|go\.mod)$/.test(u)
      )
    ).toBe(true);

    const discRes = await githubDisconnectPost(
      jsonReq("http://localhost/api/v1/connectors/github/disconnect", "POST")
    );
    expect(discRes.status).toBe(200);
    const statusAfter = await (
      await githubStatusGet(jsonReq("http://localhost/api/v1/connectors/github/status", "GET"))
    ).json();
    expect(statusAfter.connected).toBe(false);
  });

  it("schedules FSRS-lite fields for Owner and hides them from Visitors and full-export", async () => {
    const topic = await prisma.roadmap.create({
      data: { slug: "fsrs-topic", title: "FSRS Topic" },
    });
    const lesson = await prisma.roadmapItem.create({
      data: { roadmapId: topic.id, slug: "spaced-lesson", title: "Spaced Lesson", status: "known" },
    });

    const patchRes = await itemPatch(
      jsonReq(`http://localhost/api/v1/roadmaps/items/${lesson.id}`, "PATCH", {
        markReviewed: true,
      }),
      { params: Promise.resolve({ id: lesson.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).item;
    expect(patched.reviewIntervalDays).toBe(3);
    expect(patched.easeScore).toBe(2.6);
    expect(patched.nextReviewAt).toBeTruthy();

    const ownerTopic = await (
      await roadmapSlugGet(
        jsonReq("http://localhost/api/v1/roadmaps/fsrs-topic", "GET"),
        { params: Promise.resolve({ slug: "fsrs-topic" }) }
      )
    ).json();
    expect(ownerTopic.items[0].reviewIntervalDays).toBe(3);
    expect(ownerTopic.items[0].nextReviewAt).toBeTruthy();

    writeAccess.hasWriteAccess.mockResolvedValue(false);
    const visitorTopic = await (
      await roadmapSlugGet(
        jsonReq("http://localhost/api/v1/roadmaps/fsrs-topic", "GET"),
        { params: Promise.resolve({ slug: "fsrs-topic" }) }
      )
    ).json();
    expect(visitorTopic.items[0]).not.toHaveProperty("reviewIntervalDays");
    expect(visitorTopic.items[0]).not.toHaveProperty("nextReviewAt");
    expect(visitorTopic.items[0]).not.toHaveProperty("easeScore");

    const exportBody = await (
      await fullExportGet(jsonReq("http://localhost/api/v1/roadmaps/full-export", "GET"))
    ).json();
    expect(exportBody.roadmaps[0].items[0]).not.toHaveProperty("reviewIntervalDays");
    expect(exportBody.roadmaps[0].items[0]).not.toHaveProperty("nextReviewAt");
    expect(exportBody.roadmaps[0].items[0]).not.toHaveProperty("easeScore");
  });
});
