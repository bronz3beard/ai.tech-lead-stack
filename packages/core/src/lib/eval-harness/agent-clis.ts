/** The agent programs that a command may start, and how they get a prompt. */
import type { Provider } from './inventory-schema';

type Concrete = Pick<Provider, 'name' | 'locality'>;
export const AGENT_CLIS: Record<string, Concrete> = {
  codex: { name: 'openai', locality: 'cloud' },
  claude: { name: 'anthropic', locality: 'cloud' },
  gemini: { name: 'google', locality: 'cloud' },
  agy: { name: 'google', locality: 'cloud' },
  ollama: { name: 'ollama', locality: 'local' },
};
export const isAgent = (name: unknown): name is string =>
  typeof name === 'string' && Object.hasOwn(AGENT_CLIS, name);
export const PROMPT_ARGS = new Set(['exec', '-p', '--print', 'run']);
/** The name of something that starts a program. */
export const STARTS =
  /spawn|exec|run|pipe|shell|system|command|cmd|process|\bzx\b/i;
