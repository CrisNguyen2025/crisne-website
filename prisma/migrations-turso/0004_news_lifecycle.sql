-- AlterTable
ALTER TABLE "NewsSource" ADD COLUMN "pausedUntil" DATETIME;

ALTER TABLE "NewsItem" ADD COLUMN "purgeAfter" DATETIME;
ALTER TABLE "NewsItem" ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "NewsItem" ADD COLUMN "remindAt" DATETIME;
ALTER TABLE "NewsItem" ADD COLUMN "triageVersion" INTEGER NOT NULL DEFAULT 0;
-- CreateTable
CREATE TABLE "NewsUndo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "NewsDecision" (
    "itemId" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT,
    "dismissed" BOOLEAN NOT NULL,
    "reason" TEXT,
    "decidedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "NewsBlockedUrl" (
    "canonicalUrl" TEXT NOT NULL PRIMARY KEY
);

CREATE INDEX "NewsItem_reviewStatus_purgeAfter_idx" ON "NewsItem"("reviewStatus", "purgeAfter");
CREATE INDEX "NewsUndo_expiresAt_idx" ON "NewsUndo"("expiresAt");
CREATE INDEX "NewsUndo_itemId_idx" ON "NewsUndo"("itemId");
CREATE INDEX "NewsDecision_sourceId_decidedAt_idx" ON "NewsDecision"("sourceId", "decidedAt");
CREATE INDEX "NewsDecision_decidedAt_idx" ON "NewsDecision"("decidedAt");
UPDATE NewsItem SET dismissedAt = COALESCE(dismissedAt, updatedAt), isSaved = false, archivedAt = NULL
WHERE reviewStatus = 'dismissed';
UPDATE NewsItem SET purgeAfter = CASE WHEN typeof(dismissedAt) = 'integer' THEN dismissedAt + 1209600000
ELSE strftime('%Y-%m-%dT%H:%M:%fZ', dismissedAt, '+14 days') END WHERE reviewStatus = 'dismissed';
