-- ADR-0036: mặt của Lesson sẽ hỏi lần sau ở /digest (Owner-only)
ALTER TABLE "RoadmapItem" ADD COLUMN "reviewFacet" TEXT;
