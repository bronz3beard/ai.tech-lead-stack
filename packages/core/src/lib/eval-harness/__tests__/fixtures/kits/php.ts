import { indented, type KitRows, uncomment } from './rows';

const FILE = 'src/ask.php';
const CALL = `$response = $client->responses()->create(['model' => 'qwen3:8b', 'input' => $prompt]);
    $text = $response->outputText;
`;
const READ = `    $data = json_decode($text, true, 512, JSON_THROW_ON_ERROR);
`;

const SHAPE = `    $fields = ['replaceWithYourFields' => 'is_string']; // the test of each: is_string, is_int, is_numeric, is_bool, is_array
`;
const CHECK = [
  '$answer = json_decode($text, true, 512, JSON_THROW_ON_ERROR);',
  'foreach ($fields as $field => $isRight) {',
  '    if (!$isRight($answer[$field] ?? null)) {',
  '        throw new \\JsonException("The answer does not fit: $text");',
  '    }',
  '}',
];
const ABOVE = '    // Put $fields above the loop.\n';

export const php: KitRows = {
  language: 'php',
  file: FILE,
  code: `<?php

namespace App\\Ai;

use OpenAI\\Contracts\\ClientContract;

// BESIDE
function ask(string $prompt, ?ClientContract $client = null): string
{
    $client ??= \\OpenAI::factory()->withBaseUri('http://localhost:11434/v1')->withApiKey('ollama')->make();
    // BEFORE
    ${CALL}    // AFTER
${READ}    file_put_contents('answer.txt', $data['status']);
    return $text;
}
`,
  written: {
    'CL-GATE': [
      ['tests/SrcAsk6dec709dTest.php', '// require_once', 'require_once'],
      ['tests/SrcAsk6dec709dTest.php', '// use function', 'use function'],
      [
        'tests/SrcAsk6dec709dTest.php',
        "self::fail('Not written yet');",
        `$message = ['content' => [['text' => '{"status":"ok"}']]];
        $answer = \\OpenAI\\Responses\\Responses\\CreateResponse::fake(['output' => [1 => $message]]);
        $client = new \\OpenAI\\Testing\\ClientFake([$answer]);
        self::assertSame('{"status":"ok"}', ask('a question', $client));`,
      ],
    ],
    'CL-EVAL': [
      ['evals/src--ask-6dec709d.php', '// require_once', 'require_once'],
      ['evals/src--ask-6dec709d.php', '// require_once', 'require_once'],
      ['evals/src--ask-6dec709d.php', '// use function', 'use function'],
      [
        'evals/src--ask-6dec709d.php',
        "throw new LogicException('Not written yet')",
        'return ask($question)',
      ],
    ],
    'CL-TYPE': [
      ...uncomment(FILE, CHECK),
      [FILE, READ, ''],
      [FILE, "$data['status']", "$answer['replaceWithYourFields']"],
    ],
    'LR7-context-budget': [
      [FILE, "'input' => $prompt", "'input' => fitToContext($prompt, 3000)"],
    ],
    'LR7-retry': [
      [FILE, `    ${CALL}`, ''],
      [FILE, SHAPE, ''],
      [FILE, indented('    ', CHECK), ''],
      [FILE, ABOVE, `${SHAPE}${ABOVE}`],
      [
        FILE,
        "            throw new \\LogicException('Not written yet');\n",
        '',
      ],
      [
        FILE,
        '// $text = the answer of your own call;\n',
        CALL.replace('\n    ', '\n            '),
      ],
      [
        FILE,
        '            // $answer = json_decode($text, true, 512, JSON_THROW_ON_ERROR); then the check of its fields\n',
        indented('            ', CHECK),
      ],
      ...uncomment(FILE, ['break;']),
    ],
  },
  packages: ['phpunit/phpunit'],
  names: [
    {
      file: 'src/ask.php',
      code: '<?php\nnamespace App\\Ai;\nfunction ask() {}\n',
      test: 'tests/SrcAsk6dec709dTest.php',
      eval: 'evals/src--ask-6dec709d.php',
      holds: [
        "// require_once __DIR__ . '/../src/ask.php';\n// use function App\\Ai\\ask;\n",
        'final class SrcAsk6dec709dTest extends TestCase',
        '- run: vendor/bin/phpunit tests',
        '// Run it with: php evals/src--ask-6dec709d.php\n',
        "// require_once __DIR__ . '/../vendor/autoload.php';\n",
        "file_get_contents('evals/src--ask-6dec709d.json')",
      ],
    },
    {
      // Composer finds a class by its namespace.
      file: 'services/api/src/Ai/OrderAsk.php',
      code: '<?php\nnamespace Shop\\Ai;\nfinal class OrderAsk\n{\n    public function ask() {}\n}\n',
      project: { 'services/api/composer.json': '{}\n' },
      test: 'services/api/tests/SrcAiOrderAskD6b3fcf3Test.php',
      eval: 'services/api/evals/src--Ai--OrderAsk-d6b3fcf3.php',
      holds: [
        '// 1. Load the code to test:\n// use Shop\\Ai\\OrderAsk;\n',
        'final class SrcAiOrderAskD6b3fcf3Test extends TestCase',
        'phpunit tests\n        working-directory: "services/api"',
        '// Run it in services/api with: php evals/src--Ai--OrderAsk-d6b3fcf3.php\n',
      ],
    },
    {
      file: 'lib/my-ask.php',
      code: '<?php\nfunction ask() {}\n',
      test: 'tests/LibMyAsk512e9c68Test.php',
      eval: 'evals/lib--my-ask-512e9c68.php',
      holds: [
        "// require_once __DIR__ . '/../lib/my-ask.php';\nuse PHPUnit",
        'final class LibMyAsk512e9c68Test extends TestCase',
        "file_get_contents('evals/lib--my-ask-512e9c68.json')",
      ],
    },
    {
      // No class can be called 2faTest.
      file: 'src/2fa.php',
      code: '<?php\nfunction ask() {}\n',
      test: 'tests/Src2faC4f599a1Test.php',
      eval: 'evals/src--2fa-c4f599a1.php',
      holds: ['final class Src2faC4f599a1Test extends', "'/../src/2fa.php'"],
    },
  ],
};
