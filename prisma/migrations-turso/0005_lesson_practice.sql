CREATE TABLE IF NOT EXISTS "LessonPracticeSet" (
    "lessonId" TEXT NOT NULL PRIMARY KEY,
    "sourceHash" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "payload" TEXT NOT NULL,
    CONSTRAINT "LessonPracticeSet_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "RoadmapItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
