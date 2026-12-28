import { NOT_WRITTEN } from '../not-written';
import {
  type Kit,
  type KitPlace,
  packageOf,
  pascal,
  runWith,
  TOO_FEW,
} from './kit';

const FIRST_NAME =
  /^[ \t]*(?:(?:abstract|final|readonly)[ \t]+)*(class|function)[ \t]+&?(\w+)/m;

/** The lines that load and name the project's code, as comments. */
function loadOf(place: KitPlace) {
  const [, kind, name] = FIRST_NAME.exec(place.unit?.lexed.code ?? '') ?? [];
  const namespace = packageOf(place).replaceAll('.', '\\');
  const lines = [];
  // Composer finds a class by its namespace, but no function.
  if (kind !== 'class' || !namespace)
    lines.push(`// require_once __DIR__ . '/../${place.file}';`);
  if (name && namespace)
    lines.push(
      `// use ${kind === 'class' ? '' : 'function '}${namespace}\\${name};`
    );
  return lines.join('\n');
}

export const php: Kit = {
  project: /^composer\.json$/,
  // Every class starts with `\`, because the file can have a namespace.
  shape: {
    needs: 'PHP 7.3 or newer',
    fields: `$fields = ['replaceWithYourFields' => 'is_string']; // the test of each: is_string, is_int, is_numeric, is_bool, is_array`,
    check: `$answer = json_decode($text, true, 512, JSON_THROW_ON_ERROR);
foreach ($fields as $field => $isRight) {
    if (!$isRight($answer[$field] ?? null)) {
        throw new \\JsonException("The answer does not fit: $text");
    }
}`,
  },
  limit: {
    code: `/** Stops when a text is too long: a local model cuts it without saying so. */
function fitToContext(string $text, int $maxTokens): string
{
    if (strlen($text) > $maxTokens * 4) {
        throw new \\InvalidArgumentException(sprintf('The input has %d bytes; %d tokens are about %d.', strlen($text), $maxTokens, $maxTokens * 4));
    }
    return $text;
}
`,
    use: '  fitToContext($prompt, 3000) in place of $prompt',
  },
  retry: `// Put $fields above the loop.
for ($attempt = 1; $attempt <= 2; $attempt++) {
    try {
        throw new \\LogicException('${NOT_WRITTEN}');
        // $text = the answer of your own call;
        // $answer = json_decode($text, true, 512, JSON_THROW_ON_ERROR); then the check of its fields
        // break;
    } catch (\\JsonException $error) { // what both throw when the answer does not fit
        if ($attempt === 2) {
            throw $error;
        }
    }
}`,
  // PHPUnit stops at two test classes of one name, also in different folders.
  test: (place) => [
    {
      path: `tests/${pascal(place.evalName)}Test.php`,
      code: `<?php

// Needs phpunit/phpunit (tried with 12.5).
// 1. Load the code to test:
${loadOf(place)}
use PHPUnit\\Framework\\TestCase;

final class ${pascal(place.evalName)}Test extends TestCase
{
    public function test${pascal(place.name)}(): void
    {
        // 2. Call it with a model that always gives the same answer, and check the result.
        self::fail('${NOT_WRITTEN}');
    }
}
`,
    },
  ],
  ci: () => ({
    steps: [
      'composer install # needs phpunit: composer require --dev phpunit/phpunit',
      'vendor/bin/phpunit tests',
    ],
  }),
  eval: (place) => [
    {
      path: `evals/${place.evalName}.php`,
      code: `<?php

// ${runWith(place, `php evals/${place.evalName}.php`)}

// 1. Load the packages, and the code that makes the model call:
// require_once __DIR__ . '/../vendor/autoload.php';
${loadOf(place)}

function answer(string $question): string
{
    // 2. Call it here with what it needs, and return its answer as text.
    throw new LogicException('${NOT_WRITTEN}');
}

// 3. Write your own cases in this file:
$cases = json_decode(file_get_contents('${place.cases}'), true, 512, JSON_THROW_ON_ERROR);
$ready = array_filter($cases, fn (array $case): bool => $case['must'] !== []);
if (count($ready) < 3 || count($ready) < count($cases)) {
    echo '${TOO_FEW}', PHP_EOL;
    exit(1);
}

$failed = 0;
foreach ($cases as $case) {
    $text = answer($case['input']);
    $has = fn (string $word): bool => mb_stripos($text, $word) !== false;
    $ok = count(array_filter($case['must'], $has)) === count($case['must'])
        && array_filter($case['mustNot'], $has) === [];
    echo $ok ? 'PASS ' : 'FAIL ', $case['id'], PHP_EOL;
    $failed += $ok ? 0 : 1;
}
exit($failed > 0 ? 1 : 0);
`,
    },
  ],
};
