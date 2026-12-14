import { describe, it } from 'node:test';
import assert from 'node:assert';
import { resolveModelClass } from '../retro/model-class.mjs';

describe('resolveModelClass', () => {
  const cases = [
    ['flag wins over everything', { flag: 'small', env: 'large', stackEnvText: 'LOCAL_MODEL_CLASS=mid', homeEnvText: 'LOCAL_MODEL_CLASS=mid' }, 'small', 'flag'],
    ['shell env wins over the .env files', { env: 'MID', stackEnvText: 'LOCAL_MODEL_CLASS=large' }, 'mid', 'env'],
    ['stack .env wins over the home .env', { stackEnvText: 'LOCAL_MODEL_CLASS="large"', homeEnvText: 'LOCAL_MODEL_CLASS=small' }, 'large', 'stack-env'],
    ['home .env is the last source', { homeEnvText: 'OTHER=1\nLOCAL_MODEL_CLASS=small' }, 'small', 'home-env'],
    ['nothing set means no class', {}, null, 'none'],
    ['a blank defined value stops the search, as in the MCP server', { env: '', stackEnvText: 'LOCAL_MODEL_CLASS=small' }, null, 'env'],
  ];
  for (const [name, input, modelClass, source] of cases) {
    it(name, () => assert.deepStrictEqual(resolveModelClass(input), { modelClass, source }));
  }
  it('rejects an unknown class', () => assert.throws(() => resolveModelClass({ flag: 'tiny' }), /tiny/));
});
