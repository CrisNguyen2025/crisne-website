import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const writeAccessMock = vi.hoisted(() => ({
  requireWriteAccess: vi.fn(),
}));

const langfuseMock = vi.hoisted(() => ({
  createFeedbackScore: vi.fn(),
  deleteFeedbackScore: vi.fn(),
  addToReviewQueue: vi.fn(),
}));

const rateLimitMock = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
}));

const prismaMock = vi.hoisted(() => ({
  ownerActivityEvent: {
    findMany: vi.fn(),
    create: vi.fn(),
    deleteMany: vi.fn(),
  },
}));

vi.mock("@/lib/auth/write-access", () => writeAccessMock);
vi.mock("@/lib/ai/langfuse", () => langfuseMock);
vi.mock("@/lib/rate-limit", () => rateLimitMock);
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { POST as postCbotFeedback } from "@/app/api/roadmap-assistant/feedback/route";
import {
  GET as getActivityEvents,
  POST as postActivityEvent,
} from "@/app/api/v1/memories/activity-events/route";

const VALID_TRACE_ID = "0123456789abcdef0123456789abcdef";

function makeReq(method: string, url: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    ...(body !== undefined
      ? {
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        }
      : {}),
  });
}

describe("POST /api/roadmap-assistant/feedback (CB-3 Owner-only)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeAccessMock.requireWriteAccess.mockResolvedValue(null);
    rateLimitMock.checkRateLimit.mockReturnValue({
      isAllowed: true,
      retryAfterSeconds: 0,
    });
    langfuseMock.createFeedbackScore.mockResolvedValue(undefined);
    langfuseMock.deleteFeedbackScore.mockResolvedValue(undefined);
    langfuseMock.addToReviewQueue.mockResolvedValue(undefined);
  });

  it("blocks Visitor access with 401 before invoking Langfuse", async () => {
    writeAccessMock.requireWriteAccess.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 })
    );

    const res = await postCbotFeedback(
      makeReq("POST", "http://localhost/api/roadmap-assistant/feedback", {
        traceId: VALID_TRACE_ID,
        value: 1,
      })
    );

    expect(res.status).toBe(401);
    expect(langfuseMock.createFeedbackScore).not.toHaveBeenCalled();
  });

  it("rejects malformed traceId with 400", async () => {
    const res = await postCbotFeedback(
      makeReq("POST", "http://localhost/api/roadmap-assistant/feedback", {
        traceId: "not-a-hex-trace-id",
        value: 1,
      })
    );
    expect(res.status).toBe(400);
    expect(langfuseMock.createFeedbackScore).not.toHaveBeenCalled();
  });

  it("records 👍 (1), 👎 (0 + addToReviewQueue + PII mask), and undo (null) on Langfuse", async () => {
    const upRes = await postCbotFeedback(
      makeReq("POST", "http://localhost/api/roadmap-assistant/feedback", {
        traceId: VALID_TRACE_ID,
        value: 1,
      })
    );
    expect(upRes.status).toBe(204);
    expect(langfuseMock.createFeedbackScore).toHaveBeenCalledWith(
      VALID_TRACE_ID,
      1,
      {
        reason: undefined,
        comment: undefined,
        source: "roadmap-assistant",
      }
    );
    expect(langfuseMock.addToReviewQueue).not.toHaveBeenCalled();

    const downRes = await postCbotFeedback(
      makeReq("POST", "http://localhost/api/roadmap-assistant/feedback", {
        traceId: VALID_TRACE_ID,
        value: 0,
        reason: "outdated",
        comment: "Email owner@example.com should be masked",
      })
    );
    expect(downRes.status).toBe(204);
    expect(langfuseMock.createFeedbackScore).toHaveBeenLastCalledWith(
      VALID_TRACE_ID,
      0,
      {
        reason: "outdated",
        comment: expect.not.stringContaining("owner@example.com"),
        source: "roadmap-assistant",
      }
    );
    expect(langfuseMock.addToReviewQueue).toHaveBeenCalledWith(VALID_TRACE_ID);

    const undoRes = await postCbotFeedback(
      makeReq("POST", "http://localhost/api/roadmap-assistant/feedback", {
        traceId: VALID_TRACE_ID,
        value: null,
      })
    );
    expect(undoRes.status).toBe(204);
    expect(langfuseMock.deleteFeedbackScore).toHaveBeenCalledWith(VALID_TRACE_ID);
  });
});

describe("OwnerActivityEvent quiz_concept_gap filter (CB-3)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    writeAccessMock.requireWriteAccess.mockResolvedValue(null);
    prismaMock.ownerActivityEvent.findMany.mockResolvedValue([]);
    prismaMock.ownerActivityEvent.create.mockResolvedValue({
      id: "ev-gap-1",
      eventType: "quiz_concept_gap",
      topicSlug: "ai",
      entityId: "l-rag",
      summary: "Hybrid Search: thiếu RRF",
      metadataJson: "{}",
      createdAt: new Date("2026-12-13T10:00:00Z"),
    });
    prismaMock.ownerActivityEvent.deleteMany.mockResolvedValue({ count: 0 });
  });

  it("creates quiz_concept_gap events and filters GET by eventType", async () => {
    const postRes = await postActivityEvent(
      makeReq("POST", "http://localhost/api/v1/memories/activity-events", {
        eventType: "quiz_concept_gap",
        topicSlug: "ai",
        entityId: "l-rag",
        summary: "Hybrid Search: thiếu RRF",
        metadata: { concept: "RRF", wantsNewConcept: true },
      })
    );
    expect(postRes.status).toBe(201);
    expect(prismaMock.ownerActivityEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: "quiz_concept_gap",
          topicSlug: "ai",
          entityId: "l-rag",
        }),
      })
    );

    const getRes = await getActivityEvents(
      makeReq(
        "GET",
        "http://localhost/api/v1/memories/activity-events?eventType=quiz_concept_gap&limit=10"
      )
    );
    expect(getRes.status).toBe(200);
    expect(prismaMock.ownerActivityEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { eventType: "quiz_concept_gap" },
        take: 10,
      })
    );

    const badRes = await getActivityEvents(
      makeReq(
        "GET",
        "http://localhost/api/v1/memories/activity-events?eventType=invalid_type"
      )
    );
    expect(badRes.status).toBe(400);
  });
});
