/**
 * What Claude Desktop runs: applies the settings screen, then starts the server.
 * The build puts this file at the root of the extension, beside dist/.
 */
import { readFile } from 'node:fs/promises';

import { settingsFromApp } from './settings.mjs';

const packageJson = JSON.parse(
  await readFile(new URL('./package.json', import.meta.url), 'utf8')
);
const settings = settingsFromApp(process.env, packageJson);
for (const name of Object.keys(process.env))
  if (/^(TLS_|TECH_LEAD_)/.test(name)) delete process.env[name];
Object.assign(process.env, settings);

await import('./dist/mcp-server.mjs');
