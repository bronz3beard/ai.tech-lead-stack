/** Why a file was not parsed, one item a line. Never the parser's own message:
 * it quotes the file, and graph.json and the report show this text. */
import { YAMLParseError } from 'yaml';
import { z } from 'zod';

export function parseProblem(error: unknown): string[] {
  if (error instanceof z.ZodError) return z.prettifyError(error).split('\n');
  if (error instanceof SyntaxError) return ['not JSON'];
  if (error instanceof YAMLParseError)
    return [`not YAML: ${error.code}, line ${error.linePos?.[0].line ?? '?'}`];
  const { code, name } = error as NodeJS.ErrnoException;
  return [`not parsed: ${code ?? name}`];
}
