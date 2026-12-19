-- Removes passkeys and web approvals (#253): in an editor, a person starting a skill
-- is the approval (owner's decision, 2026-12-19), so nothing used them.
-- Generated with `prisma migrate diff` from the schema, plus the first statement.

-- A token given "Check review approvals" would stop the enum change below.
UPDATE "ApiToken" SET "scopes" = array_remove("scopes", 'APPROVALS_READ') WHERE 'APPROVALS_READ' = ANY("scopes");

-- AlterEnum
BEGIN;
CREATE TYPE "ApiTokenScope_new" AS ENUM ('PROJECT_SETTINGS_READ', 'NOTIFY_DEVS', 'DESIGN_REVIEW_CREATE', 'EVENTS_WRITE');
ALTER TABLE "ApiToken" ALTER COLUMN "scopes" TYPE "ApiTokenScope_new"[] USING ("scopes"::text::"ApiTokenScope_new"[]);
ALTER TYPE "ApiTokenScope" RENAME TO "ApiTokenScope_old";
ALTER TYPE "ApiTokenScope_new" RENAME TO "ApiTokenScope";
DROP TYPE "ApiTokenScope_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "Passkey" DROP CONSTRAINT "Passkey_userId_fkey";

-- DropForeignKey
ALTER TABLE "ReviewApproval" DROP CONSTRAINT "ReviewApproval_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ReviewApproval" DROP CONSTRAINT "ReviewApproval_approvedById_fkey";

-- DropForeignKey
ALTER TABLE "PasskeyChallenge" DROP CONSTRAINT "PasskeyChallenge_userId_fkey";

-- DropTable
DROP TABLE "Passkey";

-- DropTable
DROP TABLE "ReviewApproval";

-- DropTable
DROP TABLE "PasskeyChallenge";

