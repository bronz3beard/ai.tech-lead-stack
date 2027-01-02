import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { FileSystemService } from '../fs-service';

describe('FileSystemService policy resolution', () => {
  let toolbox: string;
  let project: string;

  beforeEach(async () => {
    toolbox = await fs.mkdtemp(path.join(os.tmpdir(), 'tls-policy-toolbox-'));
    project = await fs.mkdtemp(path.join(os.tmpdir(), 'tls-policy-project-'));
    await fs.mkdir(path.join(toolbox, '.ai', 'skills'), { recursive: true });
    await fs.mkdir(path.join(toolbox, '.ai', 'policies'), { recursive: true });
    await fs.mkdir(path.join(project, '.ai', 'policies'), { recursive: true });
    await fs.writeFile(
      path.join(toolbox, '.ai', 'policies', 'shared.md'),
      'toolbox policy'
    );
  });

  afterEach(async () => {
    await Promise.all([
      fs.rm(toolbox, { recursive: true, force: true }),
      fs.rm(project, { recursive: true, force: true }),
    ]);
  });

  it('uses the client policy before the toolbox policy with the same name', async () => {
    await fs.writeFile(
      path.join(project, '.ai', 'policies', 'shared.md'),
      'project policy'
    );
    const service = new FileSystemService(toolbox, project);

    await expect(service.resolvePolicies(['shared'])).resolves.toBe(
      'project policy'
    );
  });

  it('falls back to the toolbox policy and reports every missing policy', async () => {
    const service = new FileSystemService(toolbox, project);

    await expect(
      service.resolvePolicies(['shared', 'missing-one', 'missing-two'])
    ).rejects.toThrow(/missing-one.*missing-two/);
    await expect(
      service.resolvePolicies(['shared', 'missing-one'], { strict: false })
    ).resolves.toBe('toolbox policy');
  });

  it('does not reuse a cached policy after the project root changes', async () => {
    const otherProject = await fs.mkdtemp(
      path.join(os.tmpdir(), 'tls-policy-other-')
    );
    await fs.mkdir(path.join(otherProject, '.ai', 'policies'), {
      recursive: true,
    });
    try {
      const service = new FileSystemService(toolbox, project);
      await expect(service.resolvePolicies(['shared'])).resolves.toBe(
        'toolbox policy'
      );

      await fs.writeFile(
        path.join(otherProject, '.ai', 'policies', 'shared.md'),
        'other project policy'
      );
      service.setClientProjectRoot(otherProject);

      await expect(service.resolvePolicies(['shared'])).resolves.toBe(
        'other project policy'
      );
    } finally {
      await fs.rm(otherProject, { recursive: true, force: true });
    }
  });
});
