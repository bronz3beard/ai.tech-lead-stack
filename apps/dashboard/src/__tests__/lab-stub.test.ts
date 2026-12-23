/** @jest-environment node */
import * as labFlag from '@/lab-flag';
import * as labPaths from '@/lab-paths';
import * as flagStub from '../../scripts/decoupling-stubs/lab-flag';
import * as pathsStub from '../../scripts/decoupling-stubs/lab-paths';

// The decoupling CI job deletes the lab and puts these stubs in place of
// src/lab-flag.ts and src/lab-paths.ts. A missing name would break the site
// only in that job, so it is checked here.
describe('the stubs that stand in for the lab', () => {
  it('export the same names as the real files', () => {
    expect(Object.keys(flagStub).sort()).toEqual(Object.keys(labFlag).sort());
    expect(Object.keys(pathsStub).sort()).toEqual(Object.keys(labPaths).sort());
  });

  it('say the lab is off and has no paths', () => {
    expect(flagStub.labEnabled()).toBe(false);
    expect(pathsStub.LAB_PATHS).toEqual([]);
    expect(pathsStub.LAB_AUTH_PATHS).toEqual([]);
  });
});
