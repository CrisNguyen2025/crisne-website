-- Phase 4: Immutable R2 Provenance snapshot key + KnowledgeRelation workflow status & source link
ALTER TABLE "KnowledgeProvenance" ADD COLUMN "snapshotR2Key" TEXT;

ALTER TABLE "KnowledgeRelation" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'accepted';
ALTER TABLE "KnowledgeRelation" ADD COLUMN "note" TEXT;
ALTER TABLE "KnowledgeRelation" ADD COLUMN "newsItemId" TEXT REFERENCES "NewsItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "KnowledgeRelation_newsItemId_idx" ON "KnowledgeRelation"("newsItemId");
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_status_idx" ON "KnowledgeRelation"("status");
