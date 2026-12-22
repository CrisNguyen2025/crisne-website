-- ADR-0037: Publication cho Topic và Section
ALTER TABLE "Publication" ADD COLUMN "roadmapId" TEXT REFERENCES "Roadmap" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Publication" ADD COLUMN "sectionId" TEXT REFERENCES "RoadmapSection" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_roadmapId_key" ON "Publication"("roadmapId");
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_sectionId_key" ON "Publication"("sectionId");
