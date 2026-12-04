-- AlterTable
ALTER TABLE "MaieuticTurn" ADD COLUMN     "draftViolations" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "questionsCut" INTEGER NOT NULL DEFAULT 0;
