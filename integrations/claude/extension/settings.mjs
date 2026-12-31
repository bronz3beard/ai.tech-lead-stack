/**
 * Turns what the Claude Desktop settings screen puts in the environment into
 * the settings the server reads. It is the one place that knows how that app
 * behaves, so the server stays the same for every app.
 *
 * Nothing about usage is collected unless the person turned it on: the local
 * list needs its box ticked, and sending needs the address and the token.
 */

/** A field left empty, or a placeholder the app did not fill in. */
const unset = (value) => !value?.trim() || value.includes('${user_config.');

const ticked = (value) => value?.trim().toLowerCase() === 'true';

/** The address that says which version the download link holds. */
const latestDownload = ({ repository }) => {
  const [, slug] = /github\.com\/(.+?)(?:\.git)?$/.exec(repository?.url) ?? [];
  return slug
    ? `https://api.github.com/repos/${slug}/releases/tags/desktop`
    : undefined;
};

/**
 * The environment for the server. An unset name is left out, so a value in the
 * person's own settings file still applies.
 */
export function settingsFromApp(env, packageJson) {
  const { TLS_USAGE_LOG: usageLog, TLS_UPDATE_NOTICE: updates, ...rest } = env;
  const kept = Object.fromEntries(
    Object.entries(rest).filter(([, value]) => !unset(value))
  );
  return {
    ...kept,
    ...(ticked(usageLog) ? { TLS_USAGE_LOG: '1' } : {}),
    ...(ticked(updates) && latestDownload(packageJson)
      ? { TLS_UPDATE_URL: latestDownload(packageJson) }
      : {}),
  };
}
