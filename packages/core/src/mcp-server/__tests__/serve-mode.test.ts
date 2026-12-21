import { serveMode } from '../serve-mode';

describe('serveMode', () => {
  it.each([undefined, '', 'all'])(
    'serves tools and prompts for %p',
    (value) => {
      expect(serveMode(value)).toBe('all');
    }
  );

  it('serves prompts only for "prompts"', () => {
    expect(serveMode('prompts')).toBe('prompts');
  });

  it.each(['prompt', 'tools', 'PROMPTS'])(
    'stops on %p instead of guessing',
    (value) => {
      expect(() => serveMode(value)).toThrow(
        'TLS_SERVE must be "all" or "prompts"'
      );
    }
  );
});
