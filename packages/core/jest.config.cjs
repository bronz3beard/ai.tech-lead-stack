/** @type {import("jest").Config} **/
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testPathIgnorePatterns: [
    '/node_modules/',
    '<rootDir>/scripts/.*\\.test\\.mjs$',
    '<rootDir>/peripherals/.*\\.test\\.ts$'
  ],
  testMatch: [
    '**/__tests__/**/*.test.[jt]s?(x)',
    '**/?(*.)+(spec|test).[jt]s?(x)'
  ],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.(t|j)sx?$': [
      'ts-jest',
      {
        tsconfig: {
          rootDir: '.',

          jsx: 'react-jsx',
          rootDir: '.',
          // ai@7 / @ai-sdk/*@4 ship ESM .js only; ts-jest must compile them.
          allowJs: true,
        },
      },
    ],
  },
  // A file is skipped when this matches. ai, @ai-sdk/* and @workflow/serde (the
  // ESM-only packages in the AI SDK tree), zod (@ai-sdk/provider-utils imports
  // its ESM-only zod/v4/locales/en.js), fast-check (ESM-only since v5) and
  // knowledge-items (ESM only; jest.setup.ts stands in for its version.js) are
  // let through in both pnpm path forms: node_modules/.pnpm/<pkg>@<ver>/...
  // and node_modules/<pkg>/...
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm/(ai|zod|fast-check|knowledge-items|@ai-sdk\\+[a-z0-9-]+|@workflow\\+[a-z0-9-]+)@|(ai|zod|fast-check|knowledge-items|@ai-sdk|@workflow|next-auth|openid-client|jose|@panva/hkdf|preact|preact-render-to-string|@modelcontextprotocol|octokit|@octokit)/))',
  ],
};
