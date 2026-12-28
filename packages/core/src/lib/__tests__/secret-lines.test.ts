import { createHash } from 'node:crypto';

import { blankSecrets, findSecrets } from '../secret-lines';

// Every value is made up. The known forms are put together here, so that no
// secret scanner takes them for real ones.
const S = 'zzMADEUPzz0007';
const long = (n: number) => 'a1B2'.repeat(n).slice(0, n);
const dashes = '-----';

const KNOWN: [string, string][] = [
  ['a PGP key block', `${dashes}BEGIN PGP PRIVATE KEY BLOCK${dashes}`],
  ['a temporary AWS key', `id = ${'ASIA'}${'A1B2'.repeat(4)}`],
  ['a live Stripe key', ['sk', 'live', long(24)].join('_')],
  ['a restricted Stripe key', ['rk', 'live', long(24)].join('_')],
  ['a JWT', ['eyJ', '.eyJ', '.'].map((p) => p + long(20)).join('')],
  ['a SendGrid key', ['SG', long(22), long(43)].join('.')],
  ['an npm token', `//registry/:_authToken=${'npm'}_${long(36)}`],
  ['a GitLab token', `${'glpat'}-${long(20)}`],
  ['a Hugging Face token', `${'hf'}_${long(34)}`],
  ['a URL with only a password', `redis://:${S}@host:6379`],
];

/** Lines whose value only its name gives away, and what is shown when that is
 * not the line with `…` for the value. */
const NAMED: [string, string, string?][] = [
  ['a constant', `const JWT_SECRET = "${S}";`],
  ['a constant with a type', `const apiKey: string = "${S}";`],
  ['single quotes', `DB_PASSWORD = '${S}'`],
  ['a property', `  clientSecret: '${S}',`],
  ['camel case', `accessToken = "${S}"`],
  ['an API key', `OPENAI_API_KEY = "${S}"`],
  ['an access key', `AWS_SECRET_ACCESS_KEY="${S}"`],
  ['a numbered name', `API_KEY_2 = "${S}"`],
  ['a backtick string', `const jwtSecret = \`${S}\`;`],
  ['a string that goes on', `const jwtSecret = "${S}" +`],
  [
    'JSON inside a string',
    `"{\\"password\\": \\"${S}\\"}"`,
    '"{\\"password\\": …"',
  ],
  ['a Go assignment', `dbPassword := "${S}"`],
  ['an arrow of Ruby or PHP', `'password' => '${S}',`],
  ['a comparison', `if (token === '${S}') return true;`],
  ['an environment line', `CLIENT_SECRET=${S}`],
  ['a YAML line', `  password: ${S}`],
  [
    'a connection string',
    `"Server=db;User=me;Password=${S};Pool=5"`,
    '"Server=db;User=me;Password=…"',
  ],
  [
    'an account key',
    `AccountName=a;AccountKey=${S}==;Suffix=b`,
    'AccountName=a;AccountKey=…;Suffix=b',
  ],
  ['a query', `curl https://host/v1?api_key=${S}&n=1`],
  ['a bearer header', `Authorization: 'Bearer ${S}'`, "Authorization: '…'"],
  [
    'a basic header',
    `-H "Authorization: Basic ${long(16)}"`,
    '-H "Authorization: Basic …"',
  ],
  ['a header by its name', `'Ocp-Apim-Subscription-Key': '${S}'`],
  ['a header that is set', `req.setHeader('x-api-key', '${S}');`],
  ['a header by index', `headers['x-api-key'] = '${S}';`],
  ['a fallback of getenv', `os.getenv("TOKEN", "${S}")`],
  ['a fallback after or', `token = os.getenv("TOKEN") or "${S}"`],
  ['a fallback of process.env', `process.env.API_TOKEN || '${S}'`],
  ['a fallback after ??', `process.env['API_TOKEN'] ?? '${S}'`],
  [
    'a fallback in a shell',
    `"password": "\${DB_PASSWORD:-${S}}"`,
    '"password": "…"',
  ],
  ['a mail password', `auth: { user, pass: '${S}' },`],
  ['a flag', `tool --api-key ${S} run`],
  ['a flag with =', `tool --token=${S}`],
  ['a name with something behind it', `API_KEY_PROD = '${S}'`],
  ['a key of one vendor', `const groqKey = '${S}';`],
  ['a credential', `credentials: "${S}",`],
  ['a password by a short name', `const pw = '${S}';`],
  ['a short name with a word before it', `DB_PW = '${S}'`],
  ['two words written as one', `$dbpass = '${S}';`],
  ['a shorter word written as one', `$smtppwd = "${S}";`],
  ['a bearer', `const bearer = '${S}';`],
  ['a cookie', `cookie: "sid=${S}"`, 'cookie: "…"'],
  ['a type with brackets', `const token: Record<string, X> = f("${S}");`],
  ['a call', `const apiKey = decode("${S}", 'utf8');`],
  ['two strings', `const secret = '${S}' + '${S}';`],
  [
    'several words',
    "const password = 'correct horse battery';",
    "const password = '…';",
  ],
  ['an apostrophe before it', `// don't: password = "${S}"`],
  ['a value on the next line', `const apiKey =\n  '${S}';`],
  ['a call over three lines', `const token = decode(\n  '${S}'\n);`],
  [
    'a value after a comment',
    `const apiKey = // for the token service\n  '${S}';`,
  ],
  ['a comment between', `const apiKey =\n  // production\n  '${S}';`],
  ['a list', `const passwords = [\n  '${S}',\n  // old\n  '${S}',\n];`],
  ['a list of Python', `API_KEYS = [\n    "${S}",  # old\n    "${S}"]`],
  ['a list of Go', `secrets := []string{\n\t"${S}",\n\t"${S}",\n}`],
  ['a list of JSON', `{\n"secrets": [\n    "${S}",\n    "${S}"\n  ]\n}`],
  ['a list of YAML', `passwords:\n  - "${S}"\n  - ${S}\n  - ${S}`],
  ['a list of a shell', `PASSWORDS=(\n  ${S}\n  ${S}\n)`],
  ['a string over lines', `const key =\n  '${S}' +\n  '${S}' +\n  '${S}';`],
  ['a fallback after a comment', `process.env.PWD ?? // old\n  '${S}'`],
  ['a comment of YAML', `password: # of the test user\n  ${S}`],
  ['an entry of a YAML list', `- name: API_KEY\n  value: ${S}`],
  [
    'a block of YAML',
    `password: >-\n  ${S}\n  two words\nmodel: gpt-5.2`,
    'password: >-\n  …\n  …\nmodel: gpt-5.2',
  ],
  ['a flag before a line break', `tool --api-key \\\n  ${S}`],
  ['curl -u', `curl -u me:${S} https://host/v1`],
  [
    'a name and a value in one string',
    `run("password=${S}&model=x")`,
    'run("password=…")',
  ],
  ['a default of Python', `def f(token: str = "${S}"):`],
  ['a flag with a short value', 'tool --token abc', 'tool --token …'],
];

const PLAIN: [string, string][] = [
  ['process.env', 'const token = process.env.API_TOKEN;'],
  ['process.env that must be there', 'apiKey: process.env.OPENAI_API_KEY!,'],
  ['process.env with an empty fallback', "process.env.API_TOKEN ?? ''"],
  ['process.env by index', "const token = process.env['API_TOKEN'];"],
  ['os.environ', 'api_key=os.environ["OPENAI_API_KEY"],'],
  ['os.getenv', 'token = os.getenv("API_TOKEN")'],
  ['a shell variable', 'API_KEY=$OPENAI_API_KEY tool --token "$API_TOKEN"'],
  ['a CI secret', 'api-key: ${{ secrets.OPENAI_API_KEY }}'],
  [
    'another name',
    'new OpenAI({ apiKey: config.openaiKey, token: authToken })',
  ],
  ['a short name', 'new OpenAI({ apiKey })'],
  ['a key in a variable', 'createAnthropic({ apiKey: claudeKey })'],
  [
    'process.env with a digit in the name',
    'pass: process.env.E2E_PASS || null,',
  ],
  ['the word pass', 'to make code pass: changing what it asserts'],
  ['pass as a result', "const result = isGood ? 'pass' : planted;"],
  ['a call', 'const token = getToken(user);'],
  ['an awaited call', 'const secret = await readSecret(name);'],
  ['a path of Rust', 'let key = std::env::var("OPENAI_API_KEY")?;'],
  ['a type of Rust', 'pub api_key: std::string::String,'],
  ['a class of Ruby', 'secret = Aws::SecretsManager::Client.new'],
  ['a name inside a path', 'use crate::token::Utf8Token;'],
  ['a schema', 'password: z.string().min(8),'],
  ['a type', 'function login(user: string, password: string) {'],
  ['an optional type', 'token: string | undefined;'],
  ['maxTokens', 'maxTokens: 4096000,'],
  ['max_tokens', 'max_tokens = 128000000'],
  ['a number with underscores', 'const TOKEN_LIMIT = 1_000_000;'],
  ['a comment about a token', "ask(token); // one\nask('gpt-5.2-codex');"],
  ['a map of models', "const tokenModel = {\n  a: 'gpt-5.2-codex',\n};"],
  ['a list of names', 'enum TokenModel {\n  GPT4O_MINI\n  O3_MINI_2\n}'],
  ['a name before a model', "apiKey,\nmodel: openai('gpt-5.2-codex'),"],
  ['bearer in a sentence', '// uses bearer authentication'],
  ['an apostrophe', "// the user's token isn't read here"],
  ['a name in a string', "headers['x-api-key'] = config.openaiKey;"],
  ['the name of a variable', "requireEnv('OPENAI_API_KEY', 'AI_MODEL_NAME');"],
  ['a flag without a value', 'tool --token --verbose'],
  ['a flag with a variable', 'tool --token "$API_TOKEN" --api-key ${KEY}'],
];

/** Harmless too: only the text of a string is lost, or the word after a flag. */
const ONLY_TEXT: [string, string][] = [
  [
    "if (typeof token !== 'undefined') return;",
    "if (typeof token !== '…') return;",
  ],
  [
    "createOpenAI({ baseURL, apiKey: 'ollama' })('m')",
    "createOpenAI({ baseURL, apiKey: '…' })('m')",
  ],
  ['Authorization: `Bearer ${token}`,', 'Authorization: `…${token}`,'],
  ['f"Bearer {api_key}", token=token)', 'f"Bearer {api_key}", token=token)'],
  [
    'headers={"Authorization": f"Bearer {api_key}"}',
    'headers={"Authorization": f"…{api_key}"}',
  ],
  ["const tokenizer = 'o200k_base_model';", "const tokenizer = '…';"],
  ["const tokenCount = 'number_of_tokens';", "const tokenCount = '…';"],
  ["const cacheKey = 'user-settings';", "const cacheKey = '…';"],
  ["const bypass = 'feature-flag';", "const bypass = '…';"],
  [
    "const TOKENS = [\n  'one',\n  'number_of',\n];\nask('gpt-5.2-codex');",
    "const TOKENS = [\n  'one',\n  '…',\n];\nask('gpt-5.2-codex');",
  ],
  ["const TOKEN_BUDGET = '4000 per call';", "const TOKEN_BUDGET = '…';"],
  [
    "if (!token) throw new Error('missing token');",
    "if (!token) throw new Error('…');",
  ],
  ['docker login --password-stdin registry', 'docker login --password-stdin …'],
];

describe('findSecrets', () => {
  it.each(KNOWN)('knows %s', (_label, line) => {
    expect(findSecrets(`one\n${line}`)).toMatchObject([{ line: 2 }]);
  });

  // `continuity` blocks a file on a hit, so it asks for known forms only.
  it.each(NAMED)('is not wider than before for %s', (_label, line) => {
    const before =
      /\b(?:password|passwd|secret|token|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i;
    const lines = line.split('\n');
    expect(findSecrets(line).length > 0).toBe(
      lines.some((l) => before.test(l))
    );
  });
});

describe('blankSecrets: a value under its name', () => {
  it.each(NAMED)('blanks %s', (...[, line, shown]) => {
    expect(blankSecrets(line)).toBe(shown ?? line.replaceAll(S, '…'));
  });

  it.each(PLAIN)('leaves %s alone', (_label, line) => {
    expect(blankSecrets(line)).toBe(line);
  });

  it.each(ONLY_TEXT)('keeps the code of %s', (line, shown) => {
    expect(blankSecrets(line)).toBe(shown);
  });

  it('keeps the lines, whatever ends them', () => {
    const text = `const apiKey =\r\n  '${S}';\r\n\r\nask(apiKey);`;
    expect(blankSecrets(text)).toBe("const apiKey =\n  '…';\n\nask(apiKey);");
  });
});

describe('blankSecrets: a value without quotes in a config file', () => {
  it.each([
    ['password: correcthorse', 'password: …'],
    ['password: correct horse battery', 'password: …'],
    ['db.password=correcthorse', 'db.password=…'],
    ['api_key = 1234567890', 'api_key = …'],
    ['password:\n  correct horse', 'password:\n  …'],
    [
      'tokens:\n  - a horse\n  - two horses\nmodel: b',
      'tokens:\n  …\n  …\nmodel: b',
    ],
    ['{user: app, password: correcthorse}', '{user: app, password: …'],
    ['password: "correct horse" # old', 'password: "…" # old'],
    ['password: $DB_PASSWORD', 'password: $DB_PASSWORD'],
    ['password: ${DB_PASSWORD}', 'password: ${DB_PASSWORD}'],
    ['password: !secret db_password', 'password: !secret db_password'],
    ['max_tokens: 400\nmodel: gpt-5.2', 'max_tokens: 400\nmodel: gpt-5.2'],
  ])('shows %j as %j', (text, shown) => {
    for (const file of ['a/app.yml', 'ai.yaml', 'a.toml', 'x.PROPERTIES'])
      expect(blankSecrets(text, file)).toBe(shown);
  });

  it('is a variable or a limit in code', () => {
    const text = 'login({ password: userPassword, maxTokens: 1000000 });';
    expect(blankSecrets(text, 'src/config.ts')).toBe(text);
    expect(blankSecrets(text)).toBe(text);
  });
});

describe('blankSecrets: a value by its form', () => {
  it.each(KNOWN.slice(1))('blanks %s and keeps the line', (_label, line) => {
    const blank = blankSecrets(`one\n${line} // two`);
    expect(blank).toMatch(/^one\n.*….* \/\/ two$/);
    expect(blank).not.toMatch(/zzMADEUP|a1B2/i);
  });

  it('keeps what stands around a value', () => {
    expect(blankSecrets(`redis://app:${S}@host:6379/0`)).toBe(
      'redis://…@host:6379/0'
    );
    expect(blankSecrets(`//registry/:_authToken=npm_${long(36)}`)).toBe(
      '//registry/:_authToken=…'
    );
  });

  it.each([
    [`redis://app:p@ss${S}@host:6379/0`, 'redis://…@host:6379/0'],
    [`amqp://app:${S}/q7@rabbit:5672`, 'amqp://…@rabbit:5672'],
    [`dsn := "app:${S}@tcp(db:3306)/app"`, 'dsn := "…@tcp(db:3306)/app"'],
    [`DSN=app:p@ss${S}@unix(/tmp/x.sock)/app`, 'DSN=…@unix(/tmp/x.sock)/app'],
    [`open("mysql", "app:${S}@/app")`, 'open("mysql", "…@/app")'],
    ['`postgres://${user}:${pw}@${host}/app`', '`postgres://…@${host}/app`'],
  ])('blanks who signs in at an address in %s', (line, expected) => {
    expect(blankSecrets(line)).toBe(expected);
  });

  it.each([
    ['in a string', `ask('${long(16)}')`, "ask('…')"],
    ['in a header', `-H "X-Custom: ${long(32)}"`, '-H "X-Custom: …"'],
    ['with its padding', `x: ${long(43)}=`, 'x: …'],
    ['in base64', `x("${long(20)}+/${long(20)}==")`, 'x("…")'],
    ['of capitals', `x("${long(24).toUpperCase()}")`, 'x("…")'],
    ['of hex digits', `x("${'0a1b2c3d'.repeat(4)}")`, 'x("…")'],
    ['for curl', `curl -u me:${long(24)} host`, 'curl -u me:… host'],
    ['after a prefix', `x('key-1_${long(20)}')`, "x('…')"],
  ])('blanks a random run of characters %s', (_label, line, expected) => {
    expect(blankSecrets(line)).toBe(expected);
  });

  it.each([
    'handleOAuth2Callback(createHttp2Session, base64EncodedValue)',
    'const usage = convertV2UsageToV3(convertV4PromptToV3(chunk));',
    'const result = await callGpt4oMiniWithRetry(useGpt4oTranscription());',
    'const isGpt4oCompatible = supportsVision(defaultModelGpt4o);',
    'const i18n = initI18nextHttpBackend2();',
    "generateText({ model: 'claude-sonnet-4-6-20260114' })",
    "bedrock('anthropic.claude-3-5-sonnet-20241022-v2:0')",
    "together('meta-llama/Llama-3.3-70B-Instruct-Turbo')",
    "import x from '../../lib/oauth2/createUser2Session-v2';",
    'const MAX = 12345678901234567890;',
    "const id = '123e4567-e89b-12d3-a456-426614174000';",
    '====================================================',
    'const url = `https://${host}/v1/chat/completions`;',
    'const url = `http://localhost:${port}/@vite/client`;',
    "import x from 'https://localhost:3000/react@18/index.js';",
    "import { cn } from '@/lib/utils';",
    'git clone git@github.com:org/repo.git npm:react@18',
  ])('leaves %s alone', (line) => {
    expect(blankSecrets(line)).toBe(line);
  });

  describe('a private key', () => {
    const begin = `${dashes}BEGIN RSA PRIVATE KEY${dashes}`;
    const end = begin.replace('BEGIN', 'END');
    const random = [1, 2, 3].map((i) =>
      createHash('sha512').update(`made up ${i}`).digest('base64').slice(0, 64)
    );

    it('is blanked whole, whatever its lines look like', () => {
      const key = ['x = `', begin, 'Version: 1', '', 'abcd', 'Qg==', end, '`;'];
      const shown = ['x = `', '…', '…', '', '…', '…', '…', '`;'];
      expect(blankSecrets(key.join('\n'))).toBe(shown.join('\n'));
      expect(blankSecrets(`K = "${begin}\\nabcd\\n${end}";`)).toBe('K = "…";');
    });

    it('is blanked by its data when the file ends before the key does', () => {
      const file = [begin, ...random.slice(0, 2), random[2].slice(0, 30)];
      expect(blankSecrets(file.join('\n'))).toBe(`${begin}\n…\n…\n…`);
    });

    it('is not begun by the name of its first line', () => {
      const text = `const HEADER = '${begin}';\n\nif (a) {\n  run(b);\n}`;
      expect(blankSecrets(text)).toBe(text);
    });

    it.each(['', '\\n'])('is not begun by a string of that line%s', (nl) => {
      const code = `const A = '${begin}${nl}';\nask(A);\nconst B = '${end}';`;
      expect(blankSecrets(code)).toBe(code);
      expect(
        blankSecrets(`pem.replace("${begin}${nl}", "").trim("${end}")`)
      ).toBe(`pem.replace("${begin}${nl}", "").trim("…")`);
    });

    it.each([',', ' +', ' + "\\n" +', ' .', ' > k'])(
      'is blanked in strings with "%s" between',
      (sign) => {
        const key = [begin, 'abcd'.repeat(16), 'Qg==', end];
        const text = key.map((line) => `'${line}'${sign}`).join('\n');
        expect(blankSecrets(`${text};`)).toBe(`'…\n…\n…\n…'${sign};`);
      }
    );
  });
});

describe('a very long line', () => {
  it.each([
    'a.',
    'a:',
    'a-',
    'token=',
    'token: ',
    'password ',
    '--token ',
    'Bearer ',
    'eyJ',
    'eyJaaaaaaaa.',
    'eyJaaaaaaaa-',
    'SG.',
    '://',
    '://a:',
    'pk_1',
    '-----BEGIN ',
    '-----BEGIN PRIVATE KEY-----',
    'A ',
    '"',
    'token="',
    'a=',
    "'",
    '(',
    '\\',
    '${',
    'token(',
    '-u a:',
    'aA1',
  ])('of %s is quick', (part) => {
    const line = part.repeat(Math.ceil(100_000 / part.length));
    // Processor time: a busy machine makes the clock no measure.
    const { user } = process.cpuUsage();
    findSecrets(line);
    blankSecrets(line);
    blankSecrets(`-----BEGIN PRIVATE KEY-----${line}`);
    blankSecrets(`token = "${line}`);
    blankSecrets(line, 'a.yml');
    expect(process.cpuUsage().user - user).toBeLessThan(2_000_000);
  });
});
