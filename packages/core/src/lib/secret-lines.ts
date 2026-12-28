/**
 * Which lines of a text look like a key or a password. Pure, with no process or
 * file access, so eval-harness can ask it before code goes into a prompt.
 *
 * No pattern here may read a long line again and again: each starts only where
 * a word starts, or reads a limited number of characters.
 */

/** Known forms. `continuity` blocks a file on one, so a name alone is not here.
 * Earlier rules win, so one line gets the most specific name. */
const CONTENT_RULES: { rule: string; pattern: RegExp }[] = [
  {
    rule: 'private-key',
    pattern: /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----/,
  },
  { rule: 'aws-access-key', pattern: /\bA(?:KIA|SIA)[0-9A-Z]{16}\b/ },
  {
    rule: 'github-token',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/,
  },
  { rule: 'gitlab-token', pattern: /\bglpat-[A-Za-z0-9_-]{20}/ },
  { rule: 'anthropic-key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { rule: 'openai-key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  { rule: 'stripe-key', pattern: /\b[rs]k_live_[A-Za-z0-9]{16}/ },
  { rule: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}/ },
  { rule: 'slack-token', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { rule: 'clickup-token', pattern: /\bpk_[0-9]+_[A-Z0-9]{20,}/ },
  { rule: 'npm-token', pattern: /\bnpm_[A-Za-z0-9]{36}/ },
  { rule: 'hugging-face-token', pattern: /\bhf_[A-Za-z0-9]{30}/ },
  {
    rule: 'sendgrid-key',
    pattern: /(?<![\w.-])SG\.[\w-]{16,80}\.[\w-]{16}/,
  },
  { rule: 'jwt', pattern: /(?<![\w.-])eyJ[\w-]{8,2000}\.eyJ[\w-]{8}/ },
  {
    rule: 'url-with-password',
    pattern: /[a-z0-9+.-]:\/\/[^\s:@/]*:[^\s@/]+@/i,
  },
  {
    rule: 'assigned-secret',
    pattern:
      /\b(?:password|passwd|secret|token|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i,
  },
];

/** Secret-looking lines in a text. Reports rule and line, never the value. */
export function findSecrets(content: string): { rule: string; line: number }[] {
  const found: { rule: string; line: number }[] = [];
  content.split('\n').forEach((text, index) => {
    const hit = CONTENT_RULES.find((r) => r.pattern.test(text));
    if (hit) found.push({ rule: hit.rule, line: index + 1 });
  });
  return found;
}

const HIDDEN = '…';

/** A private key up to its last line, which is 16,000 characters away at most.
 * One without a last line is a row of random runs. */
const KEY_BLOCK =
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----[^]{0,16000}?-----END [A-Z ]{0,60}-----/g;

/** The user part of an address, and the known forms up to where they end. */
const KNOWN = [
  /(?<=:\/\/)[^\s@/"'`{]{1,400}(?=@)/g,
  ...CONTENT_RULES.filter(
    ({ rule }) => rule !== 'private-key' && rule !== 'assigned-secret'
  ).map(
    ({ pattern: { source, flags } }) =>
      new RegExp(`(?:${source})[\\w.-]*`, `g${flags}`)
  ),
];

/** Whether 16 letters and digits in a row look random: a digit stands before a
 * letter that begins no word (`a1b2`, not `OAuth2Callback`), or its words have
 * fewer than three characters each. */
const isRandom = (run: string) =>
  (run.match(/[A-Za-z\d+]{16,}/g) ?? []).some((part) => {
    const words = part.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+/g) ?? [];
    return (
      /\d(?:[a-z]|[A-Z](?![a-z]))/.test(part) || part.length / words.length < 3
    );
  });

/** The text with `…` for each value that may be a secret; the same number of
 * lines. It blanks more than `findSecrets` finds, for a reader that needs the
 * code around a value and not the value. */
export function blankSecrets(text: string): string {
  const noKeys = text.replace(KEY_BLOCK, (key) =>
    key.replace(/[^\r\n]+/g, HIDDEN)
  );
  return KNOWN.reduce((t, form) => t.replace(form, HIDDEN), noKeys).replace(
    /[\w+/~-]{16,}={0,2}/g,
    (run) => (isRandom(run) ? HIDDEN : run)
  );
}

/** `accessToken` → access, token; `AWS_SECRET_ACCESS_KEY` → its four words. */
const partsOf = (name: string) =>
  name
    .split(/[_-]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
    .map((part) => part.toLowerCase())
    .filter((part) => part !== '' && !/^\d+$/.test(part));

const KEY_OF =
  /^(?:api|access|secret|private|account|subscription|auth|encryption|signing|master|shared|openai|azure|anthropic|gemini)$/;

/** Whether the last word of a name says that its value is a secret. So
 * `tokenizer`, `maxTokens` and `tokenCount` are no such names. */
function isSecretName(name: string): boolean {
  const parts = partsOf(name);
  const last = parts.at(-1) ?? '';
  return (
    /(?:password|passwd|passphrase|secret|token|apikey)$/.test(last) ||
    /^(?:pass|pwd)$/.test(last) ||
    (last === 'key' &&
      (KEY_OF.test(parts.at(-2) ?? '') || /^[A-Z\d_]+$/.test(name)))
  );
}

/** Shorter values are mostly labels, such as `apiKey: 'ollama'`. */
const MIN_VALUE = 7;
/** Characters of a value that are read. */
const MAX_VALUE = 200;
const NO_VALUE =
  /^(?:undefined|unknown|boolean|required|optional|SecretStr|SecretString)$/i;

/** `config.apiKey`, `settings.E2E_KEY!`. A word with a digit before a letter may
 * be a value, unless it is in capitals. */
const WORD =
  '(?:[A-Z][A-Z\\d_]*(?![\\w$])|[A-Za-z_$](?:(?!\\d[A-Za-z])[\\w$])*)';
const PATH = new RegExp(`^!*${WORD}(?:\\??\\.${WORD})+!?$`);

/** A value that names where the secret is: a path, `$API_KEY`, or a variable
 * such as `authToken` and `claudeKey`. */
const isReference = (value: string) =>
  NO_VALUE.test(value) ||
  PATH.test(value) ||
  /^\$[A-Z_][A-Z\d_]*$/.test(value) ||
  (/^!*[A-Za-z_]+$/.test(value) &&
    (isSecretName(value) || partsOf(value).at(-1) === 'key'));

/** What a string that starts at `text` holds, or null. It may go on after the
 * line, or after the part that is read. */
function quotedValue(text: string): string | null {
  const open = /^[@$bBfFrRuU]{0,2}\\?(["'`])/.exec(text);
  if (!open) return null;
  const rest = text.slice(open[0].length);
  const end = rest.indexOf(open[1]);
  return (end < 0 ? rest : rest.slice(0, end)).replace(/\\$/, '');
}

/** The word at `text` when it ends like a value; null for code, such as a call
 * or an index. */
const bareValue = (text: string) =>
  /^[^\s"'`,;()[\]{}<>|&]+(?=[\s"'`,;|&)}\]>\\]|$)/.exec(text)?.[0] ?? null;

/** A name, what may close it (`'name'] `, `"name")`), and what comes before its
 * value. A type may stand between: `apiKey: string = `. */
const NAME_BEFORE_VALUE =
  /(?<![\w-])([\w-]{1,80})(?![\w-])(\\?["'`])?[)\]]{0,2}\s{0,9}(:\s{0,9}[\w.]{1,40}\s{0,9}=(?![=>])|:=|=>|[=!]={1,2}|[:=]|\|\||\?\?|or\b|,)\s{0,9}/g;
/** These also stand before a value that is not a string. */
const ASSIGNS = /[^=!]=$|^[:=]$/;

const FLAG = /(?<![\w-])--([\w-]{1,80})(?![\w-])(?:=|\s{1,9})(?!-)/g;

const AUTH_HEADER = /\b(?:Bearer|Basic)\s{1,9}(?![a-z]+\b)[\w.~+/=-]{8}/i;

/** Whether a line may hold a secret: a known form, or a value under a name that
 * says so. It is wrong more often than `findSecrets`, so it is only for a reader
 * that leaves the line out. Where a secret is only read, the answer is no: that
 * line shows how the code gets it. */
export function mayHoldSecret(line: string): boolean {
  if (findSecrets(line).length > 0 || AUTH_HEADER.test(line)) return true;
  const valueAt = (at: number) => line.slice(at, at + MAX_VALUE);
  for (const m of line.matchAll(NAME_BEFORE_VALUE)) {
    const [all, name, quote, sign] = m;
    if (!isSecretName(name) || (sign === ',' && !quote)) continue;
    const text = valueAt(m.index + all.length);
    const quoted = quotedValue(text);
    // `pass` alone is also an ordinary word.
    const mayBeBare = ASSIGNS.test(sign) && name !== 'pass';
    const value = quoted ?? (mayBeBare ? bareValue(text) : null);
    if (!value || value.length < MIN_VALUE) continue;
    if (quoted === null ? !isReference(value) : !NO_VALUE.test(value))
      return true;
  }
  // A flag says what its value is, however short that is.
  for (const m of line.matchAll(FLAG)) {
    if (!isSecretName(m[1])) continue;
    const text = valueAt(m.index + m[0].length);
    const value = quotedValue(text) ?? bareValue(text);
    if (value && !/^(?:…|\$.*)$/.test(value)) return true;
  }
  return false;
}
