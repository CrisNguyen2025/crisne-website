-- ADR-0024: Ordered RoadmapSection chapters with dual-write compatibility on RoadmapItem
CREATE TABLE IF NOT EXISTS "RoadmapSection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "roadmapId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RoadmapSection_roadmapId_fkey" FOREIGN KEY ("roadmapId") REFERENCES "Roadmap" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "RoadmapSection_roadmapId_title_key" ON "RoadmapSection"("roadmapId", "title");

CREATE INDEX IF NOT EXISTS "RoadmapSection_roadmapId_order_idx" ON "RoadmapSection"("roadmapId", "order");

ALTER TABLE "RoadmapItem" ADD COLUMN "sectionId" TEXT REFERENCES "RoadmapSection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "RoadmapItem_sectionId_idx" ON "RoadmapItem"("sectionId");
