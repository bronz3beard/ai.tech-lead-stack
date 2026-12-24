import { UNVERIFIED_EDITORS } from '../unverified-editors';

describe('UNVERIFIED_EDITORS', () => {
  it('gives every editor a reason', () => {
    for (const { why } of UNVERIFIED_EDITORS) expect(why.length).toBeGreaterThan(10);
  });
});
