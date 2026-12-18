-- The project a web reflexion run started in, so resume keeps it and Agentic Health
-- can scope runs by project (#277, #254). Generated with `prisma migrate diff` from the schema.

-- AlterTable
ALTER TABLE "ReflexionRun" ADD COLUMN     "projectId" TEXT;

-- CreateIndex
CREATE INDEX "ReflexionRun_projectId_createdAt_idx" ON "ReflexionRun"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "ReflexionRun" ADD CONSTRAINT "ReflexionRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
