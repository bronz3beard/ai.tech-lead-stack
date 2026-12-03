-- Conversations and per-turn measurements for the web-only Aristotle skill
-- (/skills/aristotle). Generated with `prisma migrate diff` from the schema.

-- CreateTable
CREATE TABLE "MaieuticSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New inquiry',
    "outcome" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaieuticSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaieuticTurn" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "mode" TEXT,
    "rung" INTEGER,
    "questionCount" INTEGER,
    "violations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "directAnswerRequest" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaieuticTurn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaieuticSession_userId_updatedAt_idx" ON "MaieuticSession"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "MaieuticTurn_sessionId_createdAt_idx" ON "MaieuticTurn"("sessionId", "createdAt");

-- AddForeignKey
ALTER TABLE "MaieuticSession" ADD CONSTRAINT "MaieuticSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaieuticTurn" ADD CONSTRAINT "MaieuticTurn_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "MaieuticSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
