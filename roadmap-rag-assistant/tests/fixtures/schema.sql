-- CreateTable
CREATE TABLE "Roadmap" (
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
CREATE TABLE "RoadmapSection" (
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
CREATE TABLE "RoadmapItem" (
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
CREATE TABLE "SlugRedirect" (
    "fromSlug" TEXT NOT NULL PRIMARY KEY,
    "entity" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ThreadMessage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "threadId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "contextJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ThreadState" (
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
CREATE TABLE "OwnerMemory" (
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
CREATE TABLE "OwnerPreference" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'default',
    "memoryEnabled" BOOLEAN NOT NULL DEFAULT true,
    "autoObserveEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastSynthesizedAt" DATETIME,
    "lastSynthesisHash" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "OwnerActivityEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "eventType" TEXT NOT NULL,
    "topicSlug" TEXT,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,
    "metadataJson" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "NewsSource" (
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
CREATE TABLE "NewsSourceScan" (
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

-- CreateTable
CREATE TABLE "NewsItem" (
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
CREATE TABLE "NewsDismissedTombstone" (
    "canonicalUrl" TEXT NOT NULL PRIMARY KEY,
    "sourceId" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "KnowledgeProvenance" (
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
    "collectedAt" DATETIME NOT NULL,
    "extractedAt" DATETIME,
    "snapshotR2Key" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KnowledgeProvenance_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "KnowledgeProvenance_newsItemId_fkey" FOREIGN KEY ("newsItemId") REFERENCES "NewsItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "KnowledgeRelation" (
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
CREATE TABLE "Publication" (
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
CREATE TABLE "IngestJob" (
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

-- CreateTable
CREATE TABLE "NewsItemAnalysis" (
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

-- CreateTable
CREATE TABLE "SourceDiscoveryJob" (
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

-- CreateTable
CREATE TABLE "OwnerConnector" (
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

-- CreateTable
CREATE TABLE "LessonPracticeSet" (
    "lessonId" TEXT NOT NULL PRIMARY KEY,
    "sourceHash" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "payload" TEXT NOT NULL,
    CONSTRAINT "LessonPracticeSet_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Roadmap_slug_key" ON "Roadmap"("slug");

-- CreateIndex
CREATE INDEX "RoadmapSection_roadmapId_order_idx" ON "RoadmapSection"("roadmapId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapSection_roadmapId_title_key" ON "RoadmapSection"("roadmapId", "title");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapItem_slug_key" ON "RoadmapItem"("slug");

-- CreateIndex
CREATE INDEX "RoadmapItem_roadmapId_idx" ON "RoadmapItem"("roadmapId");

-- CreateIndex
CREATE INDEX "RoadmapItem_sectionId_idx" ON "RoadmapItem"("sectionId");

-- CreateIndex
CREATE INDEX "RoadmapItem_status_nextReviewAt_idx" ON "RoadmapItem"("status", "nextReviewAt");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapItem_roadmapId_title_key" ON "RoadmapItem"("roadmapId", "title");

-- CreateIndex
CREATE INDEX "SlugRedirect_entity_targetId_idx" ON "SlugRedirect"("entity", "targetId");

-- CreateIndex
CREATE INDEX "ThreadMessage_threadId_idx" ON "ThreadMessage"("threadId");

-- CreateIndex
CREATE INDEX "ThreadMessage_createdAt_idx" ON "ThreadMessage"("createdAt");

-- CreateIndex
CREATE INDEX "ThreadState_updatedAt_idx" ON "ThreadState"("updatedAt");

-- CreateIndex
CREATE INDEX "ThreadState_closedAt_updatedAt_idx" ON "ThreadState"("closedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "OwnerMemory_status_scopeTopicSlug_idx" ON "OwnerMemory"("status", "scopeTopicSlug");

-- CreateIndex
CREATE INDEX "OwnerMemory_kind_status_idx" ON "OwnerMemory"("kind", "status");

-- CreateIndex
CREATE INDEX "OwnerMemory_source_status_idx" ON "OwnerMemory"("source", "status");

-- CreateIndex
CREATE INDEX "OwnerActivityEvent_createdAt_idx" ON "OwnerActivityEvent"("createdAt");

-- CreateIndex
CREATE INDEX "OwnerActivityEvent_eventType_createdAt_idx" ON "OwnerActivityEvent"("eventType", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "NewsSource_feedUrl_key" ON "NewsSource"("feedUrl");

-- CreateIndex
CREATE INDEX "NewsSource_enabled_nextFetchAt_idx" ON "NewsSource"("enabled", "nextFetchAt");

-- CreateIndex
CREATE INDEX "NewsSourceScan_sourceId_createdAt_idx" ON "NewsSourceScan"("sourceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "NewsItem_canonicalUrl_key" ON "NewsItem"("canonicalUrl");

-- CreateIndex
CREATE UNIQUE INDEX "NewsItem_slug_key" ON "NewsItem"("slug");

-- CreateIndex
CREATE INDEX "NewsItem_reviewStatus_readState_createdAt_idx" ON "NewsItem"("reviewStatus", "readState", "createdAt");

-- CreateIndex
CREATE INDEX "NewsItem_reviewStatus_dismissedAt_idx" ON "NewsItem"("reviewStatus", "dismissedAt");

-- CreateIndex
CREATE INDEX "NewsItem_reviewStatus_purgeAfter_idx" ON "NewsItem"("reviewStatus", "purgeAfter");

-- CreateIndex
CREATE INDEX "NewsItem_isSaved_reviewStatus_createdAt_idx" ON "NewsItem"("isSaved", "reviewStatus", "createdAt");

-- CreateIndex
CREATE INDEX "NewsItem_isSaved_archivedAt_createdAt_idx" ON "NewsItem"("isSaved", "archivedAt", "createdAt");

-- CreateIndex
CREATE INDEX "NewsItem_isSaved_createdAt_idx" ON "NewsItem"("isSaved", "createdAt");

-- CreateIndex
CREATE INDEX "NewsItem_origin_createdAt_idx" ON "NewsItem"("origin", "createdAt");

-- CreateIndex
CREATE INDEX "NewsItem_createdAt_idx" ON "NewsItem"("createdAt");

-- CreateIndex
CREATE INDEX "NewsItem_sourceId_idx" ON "NewsItem"("sourceId");

-- CreateIndex
CREATE INDEX "NewsItem_ingestStatus_idx" ON "NewsItem"("ingestStatus");

-- CreateIndex
CREATE INDEX "NewsItem_normalizedTitle_idx" ON "NewsItem"("normalizedTitle");

-- CreateIndex
CREATE INDEX "NewsItem_canonicalEntityKey_idx" ON "NewsItem"("canonicalEntityKey");

-- CreateIndex
CREATE INDEX "NewsItem_isPublic_publicAt_idx" ON "NewsItem"("isPublic", "publicAt");

-- CreateIndex
CREATE INDEX "NewsDismissedTombstone_expiresAt_idx" ON "NewsDismissedTombstone"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeProvenance_claimRefKey_key" ON "KnowledgeProvenance"("claimRefKey");

-- CreateIndex
CREATE INDEX "KnowledgeProvenance_lessonId_idx" ON "KnowledgeProvenance"("lessonId");

-- CreateIndex
CREATE INDEX "KnowledgeProvenance_newsItemId_idx" ON "KnowledgeProvenance"("newsItemId");

-- CreateIndex
CREATE INDEX "KnowledgeRelation_fromLessonId_idx" ON "KnowledgeRelation"("fromLessonId");

-- CreateIndex
CREATE INDEX "KnowledgeRelation_toLessonId_idx" ON "KnowledgeRelation"("toLessonId");

-- CreateIndex
CREATE INDEX "KnowledgeRelation_newsItemId_idx" ON "KnowledgeRelation"("newsItemId");

-- CreateIndex
CREATE INDEX "KnowledgeRelation_status_idx" ON "KnowledgeRelation"("status");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeRelation_fromLessonId_toLessonId_relationType_key" ON "KnowledgeRelation"("fromLessonId", "toLessonId", "relationType");

-- CreateIndex
CREATE UNIQUE INDEX "Publication_token_key" ON "Publication"("token");

-- CreateIndex
CREATE UNIQUE INDEX "Publication_newsItemId_key" ON "Publication"("newsItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Publication_roadmapItemId_key" ON "Publication"("roadmapItemId");

-- CreateIndex
CREATE UNIQUE INDEX "Publication_roadmapId_key" ON "Publication"("roadmapId");

-- CreateIndex
CREATE UNIQUE INDEX "Publication_sectionId_key" ON "Publication"("sectionId");

-- CreateIndex
CREATE INDEX "IngestJob_status_nextRunAt_idx" ON "IngestJob"("status", "nextRunAt");

-- CreateIndex
CREATE INDEX "IngestJob_status_lockedUntil_idx" ON "IngestJob"("status", "lockedUntil");

-- CreateIndex
CREATE INDEX "IngestJob_newsItemId_idx" ON "IngestJob"("newsItemId");

-- CreateIndex
CREATE INDEX "NewsItemAnalysis_newsItemId_createdAt_idx" ON "NewsItemAnalysis"("newsItemId", "createdAt");

-- CreateIndex
CREATE INDEX "NewsItemAnalysis_newsItemId_isActive_idx" ON "NewsItemAnalysis"("newsItemId", "isActive");

-- CreateIndex
CREATE INDEX "SourceDiscoveryJob_status_createdAt_idx" ON "SourceDiscoveryJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SourceDiscoveryJob_sourceId_status_idx" ON "SourceDiscoveryJob"("sourceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerConnector_provider_key" ON "OwnerConnector"("provider");

-- CreateIndex
CREATE INDEX "NewsUndo_expiresAt_idx" ON "NewsUndo"("expiresAt");

-- CreateIndex
CREATE INDEX "NewsUndo_itemId_idx" ON "NewsUndo"("itemId");

-- CreateIndex
CREATE INDEX "NewsDecision_sourceId_decidedAt_idx" ON "NewsDecision"("sourceId", "decidedAt");

-- CreateIndex
CREATE INDEX "NewsDecision_decidedAt_idx" ON "NewsDecision"("decidedAt");

