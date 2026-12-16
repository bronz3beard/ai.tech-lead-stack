-- Per-token rate limit for agent tokens (#223): a fixed window, updated in one
-- statement. Generated with `prisma migrate diff` from the schema.

-- AlterTable
ALTER TABLE "ApiToken" ADD COLUMN     "windowCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "windowStart" TIMESTAMP(3);
