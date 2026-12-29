/**
 * Which files can hold keys or credentials, by name. Pure, with no process or
 * file access, so eval-harness can ask it before a file goes into a prompt.
 */
import path from 'node:path';

export const INDEX_DIR = '.tls-index';
/** Never indexed, searched or read, even when git tracks them (any case). */
const SENSITIVE_NAMES = [
  '*.pem',
  '*.key',
  'id_rsa*',
  'id_ed25519*',
  '*.p12',
  '*.pfx',
  '.npmrc',
  '.netrc',
];
/**
 * Name words that mark a secrets file, but only for data and config files
 * (CONFIG_EXTS or no extension): `secret-manager.ts` is ordinary source,
 * `client_secret.json` is not. A shell or SQL file counts as data: `secrets.sh`
 * often only sets keys, and a `.sql` file can be a dump.
 */
const SENSITIVE_WORDS = ['*secret*', '*credential*', 'service-account*'];
const CONFIG_EXTS = new Set([
  '',
  '.json',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.properties',
  '.txt',
  '.xml',
  '.plist',
  '.sh',
  '.sql',
]);
/** Env templates hold no secrets by convention; read_region may read them. */
const ENV_TEMPLATES = new Set(['.env.example', '.env.sample', '.env.template']);

/** Why read_region and apply_patch never touch `rel`, or null (any case). */
export function protectedReason(rel: string): string | null {
  const parts = rel.toLowerCase().split(/[\\/]/);
  if (parts.includes('.git')) {
    return 'git internals (.git) are never read or written';
  }
  if (parts.includes(INDEX_DIR)) {
    return `the code index folder (${INDEX_DIR}) is managed by the tools`;
  }
  if (parts[parts.length - 1].startsWith('.env')) {
    return 'environment files (.env*) can hold secrets';
  }
  return null;
}

/**
 * Why `rel` is never indexed, searched or read, or null (any case). Env
 * templates (.env.example, .env.sample, .env.template) are allowed here;
 * apply_patch still refuses every `.env*` (protectedReason).
 */
export function sensitiveReason(rel: string): string | null {
  const base = path.basename(rel).toLowerCase();
  const name = SENSITIVE_NAMES.find((glob) => path.matchesGlob(base, glob));
  if (name) return `files named like ${name} can hold keys or credentials`;
  const word = SENSITIVE_WORDS.find((glob) => path.matchesGlob(base, glob));
  if (word && CONFIG_EXTS.has(path.extname(base))) {
    return `data or config files named like ${word} can hold keys or credentials`;
  }
  if (ENV_TEMPLATES.has(base) && !protectedReason(path.dirname(rel))) {
    return null;
  }
  return protectedReason(rel);
}
