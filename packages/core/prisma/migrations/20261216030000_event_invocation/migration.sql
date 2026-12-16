-- Who started the work behind an event sent by an agent: the MCP request
-- (prompts/get or tools/call) and the server's verdict (user, agent, unverified).
-- Generated with `prisma migrate diff` from the schema.

-- AlterTable
ALTER TABLE "AnalyticsEvent" ADD COLUMN     "invokedBy" TEXT,
ADD COLUMN     "mcpMethod" TEXT;
