-- Phase 5 (ADR-0025): Owner-only FSRS-lite spaced repetition fields on RoadmapItem
ALTER TABLE "RoadmapItem" ADD COLUMN "reviewIntervalDays" REAL;
ALTER TABLE "RoadmapItem" ADD COLUMN "nextReviewAt" DATETIME;
ALTER TABLE "RoadmapItem" ADD COLUMN "easeScore" REAL;

CREATE INDEX IF NOT EXISTS "RoadmapItem_status_nextReviewAt_idx" ON "RoadmapItem"("status", "nextReviewAt");
