-- Removes the "Read project settings" and "Notify developers on Discord" token
-- scopes: no skill calls the web app any more (owner's decision, 2026-12-19), and
-- ui-spec-generator, their only user, no longer reads the design-system folder
-- setting or posts the Discord message. Only "Send usage events" is left.
-- Generated with `prisma migrate diff` from the schema, plus the first statement.

-- A token given either scope would stop the enum change below.
UPDATE "ApiToken" SET "scopes" = array_remove(array_remove("scopes", 'PROJECT_SETTINGS_READ'), 'NOTIFY_DEVS') WHERE "scopes" && ARRAY['PROJECT_SETTINGS_READ', 'NOTIFY_DEVS']::"ApiTokenScope"[];

-- AlterEnum
BEGIN;
CREATE TYPE "ApiTokenScope_new" AS ENUM ('EVENTS_WRITE');
ALTER TABLE "ApiToken" ALTER COLUMN "scopes" TYPE "ApiTokenScope_new"[] USING ("scopes"::text::"ApiTokenScope_new"[]);
ALTER TYPE "ApiTokenScope" RENAME TO "ApiTokenScope_old";
ALTER TYPE "ApiTokenScope_new" RENAME TO "ApiTokenScope";
DROP TYPE "ApiTokenScope_old";
COMMIT;
