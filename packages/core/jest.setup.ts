import '@testing-library/jest-dom';
import { TextEncoder, TextDecoder } from 'util';
import { TransformStream } from 'stream/web';

Object.assign(global, { TextDecoder, TextEncoder, TransformStream });

// No test reads this computer's own install record: every test runs as on a
// machine with the Developer pack only. A test that needs other packs sets
// them with `jest.mocked(readInstalledPacks).mockResolvedValueOnce([...])`.
jest.mock('./src/lib/install-record', () => ({
  ...jest.requireActual('./src/lib/install-record'),
  readInstalledPacks: jest.fn(async () => ['developer']),
  // No upgrade note either; a test sets one the same way.
  takeUpgradeNote: jest.fn(async () => null),
}));

// knowledge-items reads its version with `import.meta`, which Jest's
// CommonJS cannot run: read the same package.json here instead.
jest.mock('./node_modules/knowledge-items/dist/version.js', () => ({
  VERSION: jest.requireActual('./node_modules/knowledge-items/package.json')
    .version,
}));

afterAll(async () => {
  try {
    const { disconnectPrisma } = await import('./src/lib/prisma');
    await disconnectPrisma();
  } catch {
    // ignore
  }
});
