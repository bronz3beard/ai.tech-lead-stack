/**
 * Tool arguments without the ones that are null. Some clients send null for
 * every optional field they do not use; for us that is the same as leaving the
 * field out. A required field sent as null then counts as missing.
 */
export const withoutNulls = (args: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(args).filter(([, value]) => value !== null)
  );
