import { createHash } from 'node:crypto';

import { blankSecrets, findSecrets, mayHoldSecret } from '../secret-lines';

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

/** Lines that only the wider question finds. */
const NAMED: [string, string][] = [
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
  ['JSON inside a string', `"{\\"password\\": \\"${S}\\"}"`],
  ['a Go assignment', `dbPassword := "${S}"`],
  ['an arrow of Ruby or PHP', `'password' => '${S}',`],
  ['a comparison', `if (token === '${S}') return true;`],
  ['an environment line', `CLIENT_SECRET=${S}`],
  ['a YAML line', `  password: ${S}`],
  ['a connection string', `"Server=db;User=me;Password=${S};Pool=5"`],
  ['an account key', `AccountName=a;AccountKey=${S}==;Suffix=b`],
  ['a query', `curl https://host/v1?api_key=${S}&n=1`],
  ['a bearer header', `Authorization: 'Bearer ${S}'`],
  ['a basic header', `-H "Authorization: Basic ${long(16)}"`],
  ['a header by its name', `'Ocp-Apim-Subscription-Key': '${S}'`],
  ['a header that is set', `req.setHeader('x-api-key', '${S}');`],
  ['a header by index', `headers['x-api-key'] = '${S}';`],
  ['a fallback of getenv', `os.getenv("TOKEN", "${S}")`],
  ['a fallback after or', `token = os.getenv("TOKEN") or "${S}"`],
  ['a fallback of process.env', `process.env.API_TOKEN || '${S}'`],
  ['a fallback after ??', `process.env['API_TOKEN'] ?? '${S}'`],
  ['a fallback in a shell', `"password": "\${DB_PASSWORD:-${S}}"`],
  ['a mail password', `auth: { user, pass: '${S}' },`],
  ['a flag', `tool --api-key ${S} run`],
  ['a flag with =', `tool --token=${S}`],
  ['a flag with a short value', 'tool --token abc'],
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
  ['a schema', 'password: z.string().min(8),'],
  ['a type', 'function login(user: string, password: string) {'],
  ['an optional type', 'token: string | undefined;'],
  ['a check of the type', "if (typeof token !== 'undefined') return;"],
  ['a local label', "createOpenAI({ baseURL, apiKey: 'ollama' })('m')"],
  ['a bearer variable', 'Authorization: `Bearer ${token}`,'],
  ['bearer in a sentence', '// uses bearer authentication'],
  ['tokenizer', "const tokenizer = 'o200k_base_model';"],
  ['maxTokens', 'maxTokens: 4096000,'],
  ['max_tokens', 'max_tokens = 128000000'],
  ['tokenCount', "const tokenCount = 'number_of_tokens';"],
  ['a token budget', "const TOKEN_BUDGET = '4000 per call';"],
  ['a cache key', "const cacheKey = 'user-settings';"],
  ['a flag without a value', 'tool --token --verbose'],
  ['a flag from standard input', 'docker login --password-stdin registry'],
  ['a flag with a variable', 'tool --token "$API_TOKEN" --api-key ${KEY}'],
];

describe('findSecrets', () => {
  it.each(KNOWN)('knows %s', (_label, line) => {
    expect(findSecrets(`one\n${line}`)).toMatchObject([{ line: 2 }]);
    expect(mayHoldSecret(line)).toBe(true);
  });

  // `continuity` blocks a file on a hit, so it asks for known forms only.
  it.each(NAMED)('is not wider than before for %s', (_label, line) => {
    const before =
      /\b(?:password|passwd|secret|token|api[_-]?key)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i;
    expect(findSecrets(line).length > 0).toBe(before.test(line));
  });
});

describe('mayHoldSecret', () => {
  it.each(NAMED)('finds %s', (_label, line) => {
    expect(mayHoldSecret(line)).toBe(true);
  });

  it.each(PLAIN)('leaves %s alone', (_label, line) => {
    expect(mayHoldSecret(line)).toBe(false);
  });
});

describe('blankSecrets', () => {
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
    "generateText({ model: 'claude-sonnet-4-6-20260114' })",
    "bedrock('anthropic.claude-3-5-sonnet-20241022-v2:0')",
    "together('meta-llama/Llama-3.3-70B-Instruct-Turbo')",
    "import x from '../../lib/oauth2/createUser2Session-v2';",
    'const MAX = 12345678901234567890;',
    "const id = '123e4567-e89b-12d3-a456-426614174000';",
    '====================================================',
    'const url = `https://${host}/v1/chat/completions`;',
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
    'A ',
    '"',
    'token="',
  ])('of %s is quick', (part) => {
    const line = part.repeat(Math.ceil(100_000 / part.length));
    const start = Date.now();
    findSecrets(line);
    blankSecrets(line);
    blankSecrets(`-----BEGIN PRIVATE KEY-----${line}`);
    mayHoldSecret(line);
    mayHoldSecret(`-----BEGIN ${line}`);
    expect(Date.now() - start).toBeLessThan(500);
  });
});
