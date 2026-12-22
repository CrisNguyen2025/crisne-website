-- CreateTable
CREATE TABLE IF NOT EXISTS "Roadmap" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "icon" TEXT DEFAULT 'Layers',
    "order" INTEGER NOT NULL DEFAULT 0,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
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

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoadmapItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "roadmapId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "section" TEXT,
    "sectionId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "content" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'known',
    "statusUpdatedAt" DATETIME,
    "reviewIntervalDays" REAL,
    "nextReviewAt" DATETIME,
    "easeScore" REAL,
    "reviewFacet" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RoadmapItem_roadmapId_fkey" FOREIGN KEY ("roadmapId") REFERENCES "Roadmap" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RoadmapItem_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "RoadmapSection" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "SlugRedirect" (
    "fromSlug" TEXT NOT NULL PRIMARY KEY,
    "entity" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Roadmap_slug_key" ON "Roadmap"("slug");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoadmapSection_roadmapId_title_key" ON "RoadmapSection"("roadmapId", "title");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoadmapSection_roadmapId_order_idx" ON "RoadmapSection"("roadmapId", "order");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoadmapItem_roadmapId_idx" ON "RoadmapItem"("roadmapId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoadmapItem_sectionId_idx" ON "RoadmapItem"("sectionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoadmapItem_status_nextReviewAt_idx" ON "RoadmapItem"("status", "nextReviewAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoadmapItem_roadmapId_title_key" ON "RoadmapItem"("roadmapId", "title");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoadmapItem_slug_key" ON "RoadmapItem"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SlugRedirect_entity_targetId_idx" ON "SlugRedirect"("entity", "targetId");

-- CreateTable
CREATE TABLE IF NOT EXISTS "ThreadMessage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "threadId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "contextJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ThreadState" (
    "threadId" TEXT NOT NULL PRIMARY KEY,
    "activeTopicSlug" TEXT,
    "activeTopicTitle" TEXT,
    "activeLessonId" TEXT,
    "activeLessonTitle" TEXT,
    "activeSection" TEXT,
    "closedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OwnerMemory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "scopeTopicSlug" TEXT,
    "content" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'explicit',
    "status" TEXT NOT NULL DEFAULT 'active',
    "replacesMemoryId" TEXT,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "confidence" REAL,
    "validTo" DATETIME,
    "evidenceSnippet" TEXT,
    "sourceThreadId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "lastUsedAt" DATETIME
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OwnerPreference" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "memoryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoObserveEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastSynthesizedAt" DATETIME,
    "lastSynthesisHash" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "OwnerActivityEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventType" TEXT NOT NULL,
    "topicSlug" TEXT,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ThreadMessage_threadId_idx" ON "ThreadMessage"("threadId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ThreadMessage_createdAt_idx" ON "ThreadMessage"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ThreadState_updatedAt_idx" ON "ThreadState"("updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ThreadState_closedAt_updatedAt_idx" ON "ThreadState"("closedAt", "updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OwnerMemory_status_scopeTopicSlug_idx" ON "OwnerMemory"("status", "scopeTopicSlug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OwnerMemory_kind_status_idx" ON "OwnerMemory"("kind", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OwnerMemory_source_status_idx" ON "OwnerMemory"("source", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OwnerActivityEvent_createdAt_idx" ON "OwnerActivityEvent"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "OwnerActivityEvent_eventType_createdAt_idx" ON "OwnerActivityEvent"("eventType", "createdAt");

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsSource" (
    "pausedUntil" DATETIME,
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "feedUrl" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'rss',
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "fetchIntervalDays" INTEGER NOT NULL DEFAULT 1,
    "fetchHour" INTEGER NOT NULL DEFAULT 7,
    "allowExternalLinks" BOOLEAN NOT NULL DEFAULT false,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lastSuccessAt" DATETIME,
    "nextFetchAt" DATETIME,
    "defaultTopicSlug" TEXT,
    "defaultTags" TEXT NOT NULL DEFAULT '[]',
    "etag" TEXT,
    "lastModified" TEXT,
    "lastFetchedAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsSourceScan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "queued" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "skippedErrors" INTEGER NOT NULL DEFAULT 0,
    "notModified" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "itemsJson" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsSourceScan_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "NewsSource" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsSourceScan_sourceId_createdAt_idx" ON "NewsSourceScan"("sourceId", "createdAt");

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceUrl" TEXT NOT NULL,
    "canonicalUrl" TEXT NOT NULL,
    "slug" TEXT,
    "domain" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "sourceId" TEXT,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "thumbnailUrl" TEXT,
    "tldr" TEXT,
    "takeaways" TEXT NOT NULL DEFAULT '[]',
    "summaryMeta" TEXT,
    "tags" TEXT NOT NULL DEFAULT '[]',
    "personalNote" TEXT,
    "ingestStatus" TEXT NOT NULL DEFAULT 'queued',
    "reviewStatus" TEXT NOT NULL DEFAULT 'published',
    "readState" TEXT NOT NULL DEFAULT 'unread',
    "isSaved" BOOLEAN NOT NULL DEFAULT false,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "publicAt" DATETIME,
    "extractionMethod" TEXT,
    "extractionError" TEXT,
    "normalizedTitle" TEXT,
    "canonicalEntityKey" TEXT,
    "searchText" TEXT,
    "feedFallbackText" TEXT,
    "extractedTextR2Key" TEXT,
    "possibleDuplicateOfId" TEXT,
    "publishedAt" DATETIME,
    "extractedAt" DATETIME,
    "dismissedAt" DATETIME,
    "purgeAfter" DATETIME,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "remindAt" DATETIME,
    "triageVersion" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" DATETIME,
    "compactSummary" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NewsItem_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "NewsSource" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KnowledgeProvenance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lessonId" TEXT NOT NULL,
    "claimRefKey" TEXT NOT NULL,
    "newsItemId" TEXT,
    "sourceId" TEXT,
    "relationType" TEXT NOT NULL DEFAULT 'derived_from',
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceTitle" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "authorType" TEXT NOT NULL,
    "snapshotR2Key" TEXT,
    "collectedAt" DATETIME NOT NULL,
    "extractedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeProvenance_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeProvenance_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "KnowledgeRelation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "fromLessonId" TEXT NOT NULL,
    "toLessonId" TEXT NOT NULL,
    "relationType" TEXT NOT NULL DEFAULT 'relates',
    "status" TEXT NOT NULL DEFAULT 'accepted',
    "note" TEXT,
    "newsItemId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeRelation_fromLessonId_fkey" FOREIGN KEY ("fromLessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeRelation_toLessonId_fkey" FOREIGN KEY ("toLessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeRelation_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Publication" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "newsItemId" TEXT,
    "roadmapItemId" TEXT,
    "roadmapId" TEXT,
    "sectionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Publication_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Publication_roadmapItemId_fkey" FOREIGN KEY ("roadmapItemId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Publication_roadmapId_fkey" FOREIGN KEY ("roadmapId") REFERENCES "Roadmap" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Publication_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "RoadmapSection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "IngestJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "newsItemId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'full',
    "preset" TEXT,
    "analysisPass" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "stage" TEXT,
    "forceDeep" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "nextRunAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "IngestJob_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "NewsSource_feedUrl_key" ON "NewsSource"("feedUrl");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsSource_enabled_nextFetchAt_idx" ON "NewsSource"("enabled", "nextFetchAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "NewsItem_canonicalUrl_key" ON "NewsItem"("canonicalUrl");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "NewsItem_slug_key" ON "NewsItem"("slug");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_reviewStatus_readState_createdAt_idx" ON "NewsItem"("reviewStatus", "readState", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_reviewStatus_dismissedAt_idx" ON "NewsItem"("reviewStatus", "dismissedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_isSaved_reviewStatus_createdAt_idx" ON "NewsItem"("isSaved", "reviewStatus", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_isSaved_archivedAt_createdAt_idx" ON "NewsItem"("isSaved", "archivedAt", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_isSaved_createdAt_idx" ON "NewsItem"("isSaved", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_origin_createdAt_idx" ON "NewsItem"("origin", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_createdAt_idx" ON "NewsItem"("createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_ingestStatus_idx" ON "NewsItem"("ingestStatus");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_normalizedTitle_idx" ON "NewsItem"("normalizedTitle");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_canonicalEntityKey_idx" ON "NewsItem"("canonicalEntityKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItem_isPublic_publicAt_idx" ON "NewsItem"("isPublic", "publicAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_token_key" ON "Publication"("token");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_newsItemId_key" ON "Publication"("newsItemId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_roadmapItemId_key" ON "Publication"("roadmapItemId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_roadmapId_key" ON "Publication"("roadmapId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Publication_sectionId_key" ON "Publication"("sectionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IngestJob_status_nextRunAt_idx" ON "IngestJob"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IngestJob_status_lockedUntil_idx" ON "IngestJob"("status", "lockedUntil");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "IngestJob_newsItemId_idx" ON "IngestJob"("newsItemId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeProvenance_claimRefKey_key" ON "KnowledgeProvenance"("claimRefKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeProvenance_lessonId_idx" ON "KnowledgeProvenance"("lessonId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeProvenance_newsItemId_idx" ON "KnowledgeProvenance"("newsItemId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "KnowledgeRelation_fromLessonId_toLessonId_relationType_key" ON "KnowledgeRelation"("fromLessonId", "toLessonId", "relationType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_fromLessonId_idx" ON "KnowledgeRelation"("fromLessonId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_toLessonId_idx" ON "KnowledgeRelation"("toLessonId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_newsItemId_idx" ON "KnowledgeRelation"("newsItemId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "KnowledgeRelation_status_idx" ON "KnowledgeRelation"("status");

-- CreateTable
CREATE TABLE IF NOT EXISTS "OwnerConnector" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'connected',
    "accountEmail" TEXT NOT NULL,
    "encryptedRefreshToken" TEXT NOT NULL,
    "encryptedAccessToken" TEXT,
    "tokenExpiresAt" DATETIME,
    "scopes" TEXT NOT NULL,
    "configJson" TEXT NOT NULL DEFAULT '{}',
    "lastSyncedAt" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "OwnerConnector_provider_key" ON "OwnerConnector"("provider");

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsDismissedTombstone" (
    "canonicalUrl" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsDismissedTombstone_expiresAt_idx" ON "NewsDismissedTombstone"("expiresAt");

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsItemAnalysis" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "newsItemId" TEXT NOT NULL,
    "passType" TEXT NOT NULL,
    "extractionMethod" TEXT NOT NULL,
    "preset" TEXT,
    "label" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "tldr" TEXT,
    "takeaways" TEXT NOT NULL DEFAULT '[]',
    "summaryMeta" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NewsItemAnalysis_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItemAnalysis_newsItemId_createdAt_idx" ON "NewsItemAnalysis"("newsItemId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "NewsItemAnalysis_newsItemId_isActive_idx" ON "NewsItemAnalysis"("newsItemId", "isActive");

-- CreateTable
CREATE TABLE IF NOT EXISTS "SourceDiscoveryJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "maxItems" INTEGER NOT NULL DEFAULT 5,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 2,
    "lockedUntil" DATETIME,
    "lastError" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SourceDiscoveryJob_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "NewsSource" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SourceDiscoveryJob_status_createdAt_idx" ON "SourceDiscoveryJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "SourceDiscoveryJob_sourceId_status_idx" ON "SourceDiscoveryJob"("sourceId", "status");

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsUndo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "itemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsDecision" (
    "itemId" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT,
    "dismissed" BOOLEAN NOT NULL,
    "reason" TEXT,
    "decidedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "NewsBlockedUrl" (
    "canonicalUrl" TEXT NOT NULL PRIMARY KEY
);

CREATE INDEX IF NOT EXISTS "NewsItem_reviewStatus_purgeAfter_idx" ON "NewsItem"("reviewStatus", "purgeAfter");
CREATE INDEX IF NOT EXISTS "NewsUndo_expiresAt_idx" ON "NewsUndo"("expiresAt");
CREATE INDEX IF NOT EXISTS "NewsUndo_itemId_idx" ON "NewsUndo"("itemId");
CREATE INDEX IF NOT EXISTS "NewsDecision_sourceId_decidedAt_idx" ON "NewsDecision"("sourceId", "decidedAt");
CREATE INDEX IF NOT EXISTS "NewsDecision_decidedAt_idx" ON "NewsDecision"("decidedAt");

CREATE TABLE IF NOT EXISTS "LessonPracticeSet" (
    "lessonId" TEXT NOT NULL PRIMARY KEY,
    "sourceHash" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "payload" TEXT NOT NULL,
    CONSTRAINT "LessonPracticeSet_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
