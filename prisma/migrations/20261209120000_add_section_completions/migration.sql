-- Durable section certificates. Until now a section certificate was re-derived
-- from the current lesson list on every read, so adding a lesson to a finished
-- section revoked it. A row here records that the learner finished every
-- lesson the section had at that moment; it is never deleted.
CREATE TABLE "SectionCompletion" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SectionCompletion_pkey" PRIMARY KEY ("id")
);

-- One certificate per learner per section.
CREATE UNIQUE INDEX "SectionCompletion_userId_sectionId_key" ON "SectionCompletion"("userId", "sectionId");

-- Completion lists are read per user in date order.
CREATE INDEX "SectionCompletion_userId_completedAt_idx" ON "SectionCompletion"("userId", "completedAt");

ALTER TABLE "SectionCompletion" ADD CONSTRAINT "SectionCompletion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
