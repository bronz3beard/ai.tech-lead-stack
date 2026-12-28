/**
 * Runs the cases of the prompt files on a real model: each case is sent with
 * its prompt as system text, and the answer is graded by code.
 * Which model that is, and what it costs: docs/ci.md, "Run the evals …".
 * Run: pnpm run prompt:eval [--prompt <name>] [--model <name>]
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { generateText } from 'ai';
import { fitToContext } from '../../src/lib/ai/call-guards';
import { findRepoRoot } from '../../src/lib/skills/repo-root';
import { parseFrontmatter } from '../../src/lib/skills/safe-matter';
import { buildModel, DEFAULT_MODELS, hasKey } from '../aristotle/models';
import { evalModel, quickAnswer, type Ollama } from '../eval-model';
import { gradeAnswer, promptCasesSchema } from './grade';
import { PROMPTS } from './prompts';

const CASES = 'packages/core/scripts/prompt-eval/cases';
const nameOf = (file: string) => path.basename(file, '.md');

/** The number of cases that failed; 0 too when there is no model to ask. */
export async function evalPrompts(
  argv: string[],
  run?: Ollama
): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: { prompt: { type: 'string' }, model: { type: 'string' } },
  });
  const files = PROMPTS.filter(
    (file) => values.prompt === undefined || nameOf(file) === values.prompt
  );
  // Without this a typing error would end as "nothing failed".
  if (!files.length)
    throw new Error(
      `No cases for "${values.prompt}". Choose one of: ${PROMPTS.map(nameOf).join(', ')}.`
    );
  const withKey = DEFAULT_MODELS.filter(hasKey);
  const chosen = evalModel({
    wanted: values.model,
    cloud: withKey.find((id) => id === values.model) ?? withKey[0],
    keys: 'GEMINI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY',
    run,
  });
  if (!chosen) return 0;
  const root = findRepoRoot();
  let failed = 0;
  let total = 0;
  for (const file of files) {
    const name = nameOf(file);
    const { content: system } = parseFrontmatter(
      await readFile(path.join(root, file), 'utf8')
    );
    const cases = promptCasesSchema.parse(
      JSON.parse(await readFile(path.join(root, CASES, `${name}.json`), 'utf8'))
    );
    for (const c of cases) {
      const input = fitToContext({
        input: { system, prompt: c.input },
        modelId: chosen.id,
      });
      const { text } = await generateText({
        model: buildModel(chosen.id),
        ...(chosen.isLocal && { providerOptions: quickAnswer }),
        ...input,
      });
      const wrong = gradeAnswer(c, text);
      total += 1;
      if (wrong.length) failed += 1;
      console.log(
        wrong.length
          ? `FAIL ${name}/${c.id} ${wrong.join('; ')}\n  Rule: ${c.rule}\n${text.trim().replace(/^/gm, '  | ')}`
          : `PASS ${name}/${c.id}`
      );
    }
  }
  console.log(`${chosen.id}: ${total - failed} of ${total} cases passed.`);
  return failed;
}

if (process.argv[1]?.endsWith('/eval.ts'))
  evalPrompts(process.argv.slice(2))
    .then((failed) => {
      process.exitCode = failed ? 1 : 0;
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
