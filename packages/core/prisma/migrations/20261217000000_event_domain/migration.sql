-- The skill's domain (eng, shared, product, hiring), stamped by the server from the
-- skill's validated frontmatter. Generated with `prisma migrate diff` from the schema.

-- AlterTable
ALTER TABLE "AnalyticsEvent" ADD COLUMN     "domain" TEXT;
