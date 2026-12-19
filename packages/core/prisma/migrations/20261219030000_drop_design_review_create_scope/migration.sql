-- Removes the "Create design-review sessions" token scope (#243): no skill calls
-- the web app any more (owner's decision, 2026-12-19), so nothing uses it.
-- Generated with `prisma migrate diff` from the schema, plus the first statement.

-- A token given the scope would stop the enum change below.
UPDATE "ApiToken" SET "scopes" = array_remove("scopes", 'DESIGN_REVIEW_CREATE') WHERE 'DESIGN_REVIEW_CREATE' = ANY("scopes");

-- AlterEnum
BEGIN;
CREATE TYPE "ApiTokenScope_new" AS ENUM ('PROJECT_SETTINGS_READ', 'NOTIFY_DEVS', 'EVENTS_WRITE');
ALTER TABLE "ApiToken" ALTER COLUMN "scopes" TYPE "ApiTokenScope_new"[] USING ("scopes"::text::"ApiTokenScope_new"[]);
ALTER TYPE "ApiTokenScope" RENAME TO "ApiTokenScope_old";
ALTER TYPE "ApiTokenScope_new" RENAME TO "ApiTokenScope";
DROP TYPE "ApiTokenScope_old";
COMMIT;
