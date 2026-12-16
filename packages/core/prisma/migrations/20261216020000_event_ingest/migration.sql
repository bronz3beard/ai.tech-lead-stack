-- Usage events sent by agents through POST /api/events: a token scope, and
-- provenance the server stamps on each row. Generated with `prisma migrate diff`
-- from the schema.

-- AlterEnum
ALTER TYPE "ApiTokenScope" ADD VALUE 'EVENTS_WRITE';

-- AlterTable
ALTER TABLE "AnalyticsEvent" ADD COLUMN     "apiTokenId" TEXT,
ADD COLUMN     "claimedProjectName" TEXT,
ADD COLUMN     "clientEventId" TEXT,
ADD COLUMN     "origin" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "AnalyticsEvent_apiTokenId_clientEventId_key" ON "AnalyticsEvent"("apiTokenId", "clientEventId");
