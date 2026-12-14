import { resolveModelClass } from '../model-class';

describe('resolveModelClass', () => {
  it.each([
    ['the flag first', { flag: 'small', env: 'large' }, 'small', 'flag'],
    [
      'then the environment',
      { env: 'mid', stackEnvText: 'LOCAL_MODEL_CLASS=large' },
      'mid',
      'env',
    ],
    [
      'then the stack .env',
      {
        stackEnvText: 'LOCAL_MODEL_CLASS=small',
        homeEnvText: 'LOCAL_MODEL_CLASS=large',
      },
      'small',
      'stack-env',
    ],
    [
      'then ~/.tech-lead-stack/.env',
      { stackEnvText: 'OTHER=1', homeEnvText: 'LOCAL_MODEL_CLASS=Large' },
      'large',
      'home-env',
    ],
    ['nothing set', {}, null, 'none'],
    [
      'a blank value that stops the search',
      { env: ' ', stackEnvText: 'LOCAL_MODEL_CLASS=small' },
      null,
      'env',
    ],
  ])('takes %s', (_label, input, modelClass, source) => {
    expect(resolveModelClass(input)).toEqual({
      modelClass,
      source,
      mode: modelClass === 'small' ? 'script-only' : 'full',
    });
  });

  it('throws on a value that is not a class', () => {
    expect(() => resolveModelClass({ flag: 'medium' })).toThrow(
      'LOCAL_MODEL_CLASS: "medium" is not a class. Use small, mid, large.'
    );
  });
});
