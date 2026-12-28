import type { KitRows } from './rows';

const CALL = `$response = $client->responses()->create(['model' => 'qwen3:8b', 'input' => $prompt]);
    $text = $response->outputText;
`;
const READ = `    $data = json_decode($text, true, 512, JSON_THROW_ON_ERROR);
`;

export const php: KitRows = {
  language: 'php',
  file: 'src/ask.php',
  code: `<?php

namespace App\\Ai;

use OpenAI\\Contracts\\ClientContract;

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
      ['tests/AskTest.php', '// require_once', 'require_once'],
      ['tests/AskTest.php', '// use function', 'use function'],
      [
        'tests/AskTest.php',
        "self::fail('Not written yet');",
        `$message = ['content' => [['text' => '{"status":"ok"}']]];
        $answer = \\OpenAI\\Responses\\Responses\\CreateResponse::fake(['output' => [1 => $message]]);
        $client = new \\OpenAI\\Testing\\ClientFake([$answer]);
        self::assertSame('{"status":"ok"}', ask('a question', $client));`,
      ],
    ],
    'CL-EVAL': [
      ['evals/ask.php', '// require_once', 'require_once'],
      ['evals/ask.php', '// require_once', 'require_once'],
      ['evals/ask.php', '// use function', 'use function'],
      [
        'evals/ask.php',
        "throw new LogicException('Not written yet')",
        'return ask($question)',
      ],
    ],
    'CL-TYPE': [
      ['src/ask.php', 'replaceWithYourFields', 'status'],
      ['src/ask.php', '// $answer = json', '$answer = json'],
      ['src/ask.php', '// foreach ', 'foreach '],
      ['src/ask.php', '//     if ', '    if '],
      ['src/ask.php', '//         throw ', '        throw '],
      ['src/ask.php', '//     }', '    }'],
      ['src/ask.php', '// }', '}'],
      ['src/ask.php', READ, ''],
      ['src/ask.php', "$data['status']", "$answer['status']"],
    ],
    'LR7-context-budget': [],
    'LR7-retry': [
      ['src/ask.php', `    ${CALL}    // AFTER\n${READ}`, '    // AFTER\n'],
      [
        'src/ask.php',
        "            throw new \\LogicException('Not written yet');\n",
        `            ${CALL.replace('\n    ', '\n            ')}        ${READ}            break;
`,
      ],
    ],
  },
  names: [
    {
      file: 'src/ask.php',
      code: '<?php\nnamespace App\\Ai;\nfunction ask() {}\n',
      test: 'tests/AskTest.php',
      eval: 'evals/ask.php',
      holds: [
        "// require_once __DIR__ . '/../src/ask.php';\n// use function App\\Ai\\ask;\n",
        'final class AskTest extends TestCase',
        '- run: vendor/bin/phpunit tests',
        '// Run it with: php evals/ask.php\n',
        "// require_once __DIR__ . '/../vendor/autoload.php';\n",
        "file_get_contents('evals/ask.json')",
      ],
    },
    {
      // Composer finds a class by its namespace.
      file: 'services/api/src/Ai/OrderAsk.php',
      code: '<?php\nnamespace Shop\\Ai;\nfinal class OrderAsk\n{\n    public function ask() {}\n}\n',
      project: { 'services/api/composer.json': '{}\n' },
      test: 'services/api/tests/OrderAskTest.php',
      eval: 'services/api/evals/OrderAsk.php',
      holds: [
        '// 1. Load the code to test:\n// use Shop\\Ai\\OrderAsk;\n',
        'final class OrderAskTest extends TestCase',
        'phpunit tests\n        working-directory: services/api',
        '// Run it in services/api with: php evals/OrderAsk.php\n',
      ],
    },
    {
      file: 'lib/my-ask.php',
      code: '<?php\nfunction ask() {}\n',
      test: 'tests/MyAskTest.php',
      eval: 'evals/my-ask.php',
      holds: [
        "// require_once __DIR__ . '/../lib/my-ask.php';\nuse PHPUnit",
        'final class MyAskTest extends TestCase',
        "file_get_contents('evals/my-ask.json')",
      ],
    },
  ],
};
