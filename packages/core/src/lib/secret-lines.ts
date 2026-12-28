/**
 * Keys and passwords in a text. `findSecrets` names the lines with a known form;
 * `blankSecrets` also blanks what stands behind a name such as `apiKey`. Pure,
 * with no process or file access, so eval-harness can use it on code that goes
 * into a prompt.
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
 * One without a last line is a row of random runs. A string that ends behind
 * the first line only names that line, unless a row of data follows it. */
const KEY_BLOCK =
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY(?: BLOCK)?-----(?!(?:\\[nr]){0,2}["'`](?!(?:(?!-----)[^]){0,16000}?[\w+/]{40}))(?:(?!-----BEGIN )[^]){0,16000}?-----END [A-Z ]{0,60}-----/g;

/** Who signs in at an address, up to its last `@`: `://name:password@host`,
 * `name:password@tcp(host)` and `name:password@/path`. In `://host:3000/a@1`
 * nobody does. Then the known forms, up to where they end. */
const KNOWN = [
  /(?<=:\/\/)(?:[^\s@/:"'`]{0,100}:(?!(?:\d{1,5}|\$?\{[\w.]+\})[/?#])[^\s"'`]{1,400}|[^\s@/"'`]{1,400})(?=@)/g,
  /(?<![^\s"'`=])[^\s@/:"'`=]{1,100}:(?!\/\/)[^\s"'`]{1,400}(?=@(?:[a-z]*\(|\/))/g,
  ...CONTENT_RULES.filter(
    ({ rule }) => rule !== 'private-key' && rule !== 'assigned-secret'
  ).map(
    ({ pattern: { source, flags } }) =>
      new RegExp(`(?:${source})[\\w.-]*`, `g${flags}`)
  ),
];

/** Whether 16 letters and digits in a row look random: a digit stands before a
 * letter that begins no word (`a1b2`, not `OAuth2Callback` or `Gpt4oMini`), or
 * its words are shorter than two and a half characters on average. */
const isRandom = (run: string) =>
  (run.match(/[A-Za-z\d+]{16,}/g) ?? []).some((part) => {
    const words = part.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+/g) ?? [];
    return (
      /\d(?:[a-z]|[A-Z](?![a-z]))/.test(part.replace(/4o(?=[A-Z]|$)/g, '')) ||
      part.length / words.length < 2.5
    );
  });

const SECRET_WORD =
  /^auth$|authoriz|bearer|cookie|credential|mnemonic|passphrase|passw|secret|token|(?:key|pass|pwd?|salt)s?$/i;

/** Whether a word of the name says that its value is a secret: `accessToken`,
 * `API_KEY_PROD`, `dbpass`. Wrong for `cacheKey`, at the price of one string. */
const isSecretName = (name: string) =>
  name
    .split(/[_-]|(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
    .some((word) => SECRET_WORD.test(word));

const secretNames = (text: string) =>
  [...text.matchAll(/[\w-]{2,80}/g)].filter((m) => isSecretName(m[0]));

/** A plain word, a path, a number or `$KEY`: in code that is no secret. */
const CODE =
  /^[!-]*(?:[A-Za-z_]+|[A-Za-z_$][\w$]*(?:(?:\??\.|::)[A-Za-z_$][\w$]*)+|\$\w*|[\d_]*)[!?:]?$/;
/** Files without variables: a plain word behind a secret name is its value. */
const CONFIG_FILE = /\.(?:ya?ml|toml|ini|properties|cfg|conf)$/i;

const QUOTE = String.raw`(?:\\{0,4}["'\`])?`;
/** A name with its sign, and what may stand before the value: `&a` and `!!str`
 * in YAML, `Bearer` in a header. */
const NAMED = String.raw`(?<![\w-])([\w-]{1,80})${QUOTE}[)\]]{0,2}\s{0,99}(?::?=|:(?!:))\s{0,99}(?:(?:!!\S{1,40}|&\S{1,40}|Bearer|Basic|Token)\s{1,9})?`;
const VALUE = String.raw`([^\s"'\`,;()[\]{}<>|&\\]{1,400})(?<!:)(?![\w.([])`;

const NAME_AND_SIGN = new RegExp(NAMED, 'g');
const ASSIGNED = new RegExp(`(${NAMED}${QUOTE})${VALUE}`, 'g');
const ALONE = new RegExp(String.raw`^(\s*(?:-\s+)?)${VALUE}(?=[\s,;)\\]*$)`);
/** Also `curl -u name:<value>`. */
const FLAG = new RegExp(
  String.raw`((?<![\w-])--?(?:u\s{0,9}[\w.@-]{1,80}:|([\w-]{1,80})(?:=|\s{1,9})))(?![-$<…])${VALUE}`,
  'g'
);
/** A string, also one that goes on after the line. An apostrophe in a word such
 * as `don't` starts none; the `f` of Python's `f'…'` may stand before one. */
const STRING =
  /(?:(?<=(?<![A-Za-z\d])[bBfFrRuU]{0,2})|(?=\\{0,4}["`]))(\\{0,4}["'`])((?:\\[^]|[^])*?)(\1|$)/g;
const ENV_NAME = /^[A-Z][A-Z\d]*(?:_[A-Z\d]+)+$/;
/** Code in a string: `${token}`, `${{ secrets.KEY }}`, `$KEY`, `{api_key}`. */
const CODE_IN_STRING = /(\$\{\{?[\w.!?\s]*\}\}?|\$[A-Z_]+|\{[A-Za-z_][\w.]*\})/;

/** A comment behind a sign, such as `= // old`; not the `//` of an address. */
const COMMENT = /(?<=[^\w\s/#*]\s{1,9})(?:\/\/|\/\*|#).*$/;

const ONLY_COMMENT = /^\s*(?:\/\/|\/?\*|#\s)/;
/** What a line of a list holds besides its strings: signs, or one plain item. */
const SIGNS = /^[\s,;+\\)\]}-]*$/;
const PLAIN_ITEM = /^\s*(?:-\s(?!.*:(?:\s|$)).*|[^\s,:=(){}[\]]+\s*)$/;

const hide = (text: string) =>
  text
    .split(CODE_IN_STRING)
    .map((part, i) => (i % 2 || !part ? part : HIDDEN))
    .join('');

/** The text with what stands behind its first secret name blanked, up to the
 * end. `config`: the text is a line of a config file. */
function blankBehindName(text: string, config?: { isNext: boolean }): string {
  const name = [...text.matchAll(NAME_AND_SIGN)].find(
    (m) => config?.isNext || isSecretName(m[1])
  );
  const other = config?.isNext ? text.search(/\S/) : text.length;
  const start = name ? name.index + name[0].length : other;
  const value = text.slice(start);
  // There a string has its own rule, and `!secret name` is a reference.
  return value.length < 6 || (config && /^["'!]/.test(value))
    ? text
    : text.slice(0, start) + hide(value);
}

/** The words of a command, the word behind a flag such as `--token` blanked. In
 * one line a space or a `&` in that word would look like its end. */
export const blankWords = (words: string[]) =>
  words.map((word, i) =>
    /^--?[\w-]{1,80}$/.test(words[i - 1] ?? '') &&
    isSecretName(words[i - 1]) &&
    !/^(?:-[^]*|\$\{?\w+\}?|<.*>|[\d_]+)$/.test(word)
      ? HIDDEN
      : blankBehindName(word)
  );

const isValue = (value: string) => value.length > 5 && !CODE.test(value);

/** The text with each value that is no string blanked, when its name says so or
 * the line before does. An address may hold names of its own, after its `?`. */
const blankBare = (text: string, isNext: boolean): string =>
  text.replace(ASSIGNED, (all, before, name, value) => {
    if (!isNext && !isSecretName(name)) return before + blankBare(value, false);
    return isValue(value) ? before + HIDDEN : all;
  });

/** One line of code. `isNext`: the name of its value ends the line before. */
function blankLine(line: string, isNext: boolean): string {
  const bare = blankBare(line, isNext)
    .replace(ALONE, (all, before, value) =>
      isNext && isValue(value) ? before + HIDDEN : all
    )
    // A flag says what its value is, however short that is.
    .replace(FLAG, (all, before, name, value) =>
      (!name || isSecretName(name)) && !/^[\d_]+$/.test(value)
        ? before + HIDDEN
        : all
    );
  let isAfter = isNext;
  let from = 0;
  const blank = bare.replace(STRING, (all, open, body, close, at) => {
    isAfter ||= secretNames(bare.slice(from, at)).length > 0;
    from = at + all.length;
    if (isAfter)
      return body.length < 6 || ENV_NAME.test(body)
        ? all
        : open + hide(body) + close;
    isAfter = secretNames(body).length > 0;
    return open + blankBehindName(body) + close;
  });
  return KNOWN.reduce(
    (text, form) => text.replace(form, HIDDEN),
    blank
  ).replace(/[\w+/~-]{16,}={0,2}/g, (run, at, all) =>
    // What a `(` follows is the name of a function.
    all[at + run.length] !== '(' && isRandom(run) ? HIDDEN : run
  );
}

/** The text with `…` for each value that may be a secret; the same number of
 * lines. It blanks more than `findSecrets` finds: a wrong guess costs the text
 * of a string, not a line of code. `file`: where the text is from, if known. */
export function blankSecrets(text: string, file = ''): string {
  const isConfig = CONFIG_FILE.test(file);
  let isNext = false;
  /** The indent of a YAML name whose value is the block below it. */
  let block = Infinity;
  /** The sign behind a secret name that opened a list, until a line is no item. */
  let list = '';
  const lines = text
    .replace(KEY_BLOCK, (key) => key.replace(/[^\r\n]+/g, HIDDEN))
    .split(/\r?\n/)
    .map((line) => {
      const indent = line.search(/\S/);
      if (indent < 0) return line;
      if (indent > block) {
        isNext = false;
        return line.slice(0, indent) + HIDDEN;
      }
      const code = line.replace(COMMENT, '');
      // What is left of the line without its comment and its strings.
      const signs = ONLY_COMMENT.test(line) ? '' : code.replace(STRING, '');
      // Behind a `{` of code a plain word is a field, not a value.
      if (!SIGNS.test(signs) && (list === '{' || !PLAIN_ITEM.test(signs)))
        list = '';
      isNext ||= list !== '';
      const bare = isConfig ? blankBehindName(line, { isNext }) : line;
      const blank = blankLine(bare, isNext);
      const name = secretNames(code).at(-1);
      const rest = name ? code.slice(name.index + name[0].length) : '';
      // Nothing but a sign, a bracket or a type comes after the name.
      isNext =
        name !== undefined &&
        rest.length < 60 &&
        /(?:^|[=(:]|^["'`],)[^\w;{},]*$/.test(rest);
      if (/[;)\]}]/.test(signs)) list = '';
      if (name && rest.length < 60 && !ONLY_COMMENT.test(line))
        list = /[=(:[{](?=\s*$)/.exec(rest)?.[0] ?? list;
      block = isNext && /:\s*[|>][-+\d]*\s*$/.test(rest) ? indent : Infinity;
      return blank;
    });
  return lines.join('\n');
}
