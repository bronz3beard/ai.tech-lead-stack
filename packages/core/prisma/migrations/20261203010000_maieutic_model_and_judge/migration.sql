-- Aristotle: the model behind each reply and where it ran (local or cloud),
-- plus a second model's reading of a rated session (`pnpm run aristotle:audit`).
-- Generated with `prisma migrate diff` from the schema.
-- AlterTable
ALTER TABLE "MaieuticSession" ADD COLUMN     "judgeModel" TEXT,
ADD COLUMN     "judgedAt" TIMESTAMP(3),
ADD COLUMN     "judgedOutcome" TEXT;

-- AlterTable
ALTER TABLE "MaieuticTurn" ADD COLUMN     "model" TEXT,
ADD COLUMN     "modelLocation" TEXT;

