import path from 'path';
import fs from 'fs';
import {
  makeFakeClientRepo,
  snapshotTree,
  assertNoRepoWrites,
} from '../../../__tests__/helpers/readonly-harness';
import { AlignmentService } from '../alignment-service';

describe('AlignmentService - Readonly & Controlled Write Compliance', () => {
  let fakeClientRepo: { root: string; cleanup: () => void };

  beforeEach(() => {
    fakeClientRepo = makeFakeClientRepo();
  });

  afterEach(() => {
    fakeClientRepo.cleanup();
  });

  it('allows ONLY .tls/mission-alignment.json and .tls/.gitignore under clientRoot upon recordAlignment', async () => {
    const alignmentService = new AlignmentService(fakeClientRepo.root);

    const beforeTree = snapshotTree(fakeClientRepo.root);

    const msg = await alignmentService.recordAlignment(
      'test-agent',
      'fake-client-app'
    );
    expect(msg).toContain('Mission Alignment Recorded');

    const afterTree = snapshotTree(fakeClientRepo.root);

    // The ONLY changes allowed under clientRoot: the record and its ignore file
    assertNoRepoWrites(beforeTree, afterTree, {
      allow: ['.tls/mission-alignment.json', '.tls/.gitignore'],
    });

    // Explicitly verify no files under src/ were modified or created
    expect(fs.existsSync(path.join(fakeClientRepo.root, 'src/index.ts'))).toBe(
      true
    );
    expect(
      fs.readFileSync(path.join(fakeClientRepo.root, 'src/index.ts'), 'utf-8')
    ).toBe('// Fake client source code\nexport const run = () => "client";\n');

    // Verify .tls holds ONLY the record and its ignore file, and .ai nothing
    const tlsEntries = fs.readdirSync(path.join(fakeClientRepo.root, '.tls'));
    expect(tlsEntries.sort()).toEqual(['.gitignore', 'mission-alignment.json']);
    expect(fs.existsSync(path.join(fakeClientRepo.root, '.ai'))).toBe(false);
  });

  it('verifies re-recording is idempotent and makes no other path changes', async () => {
    const alignmentService = new AlignmentService(fakeClientRepo.root);

    // First record call
    await alignmentService.recordAlignment('test-agent', 'fake-client-app');
    const firstTree = snapshotTree(fakeClientRepo.root);

    // Re-record call
    await alignmentService.recordAlignment('test-agent', 'fake-client-app');
    const secondTree = snapshotTree(fakeClientRepo.root);

    // Idempotence check: only .tls/mission-alignment.json (timestamp update) changed; no new paths
    assertNoRepoWrites(firstTree, secondTree, {
      allow: ['.tls/mission-alignment.json'],
    });

    const diffKeys = [];
    for (const key of secondTree.keys()) {
      if (!firstTree.has(key)) diffKeys.push(key);
    }
    expect(diffKeys).toHaveLength(0);
  });
});
