-- An agent token scope to read and update design-review sessions (#243).
-- Generated with `prisma migrate diff` from the schema.

-- AlterEnum
ALTER TYPE "ApiTokenScope" ADD VALUE 'DESIGN_REVIEW_UPDATE';
