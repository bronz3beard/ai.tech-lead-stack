import type { KitRows } from './rows';

const CALL = `ChatCompletion completion = await Client.CompleteChatAsync(prompt);
        var text = completion.Content[0].Text;
`;
const TYPE = `        record Answer
        {
            public required string ReplaceWithYourFields { get; init; }
        }
`;
const FILE = 'src/Shop/Ai/Ask.cs';
const TEST = 'tests/Shop.Tests/AskTests.cs';
const EVAL = 'tests/Shop.Tests/AskEval.cs';

export const csharp: KitRows = {
  language: 'csharp',
  file: FILE,
  code: `using System.ClientModel;
using System.Text.Json;
using OpenAI;
using OpenAI.Chat;

namespace Shop.Ai;

public static class Ask
{
    static readonly ChatClient Client = new("qwen3:8b", new ApiKeyCredential("none"),
        new OpenAIClientOptions { Endpoint = new Uri("http://localhost:11434/v1") });

    public static async Task<string> AskAsync(string prompt)
    {
        // BEFORE
        ${CALL}        // AFTER
        var status = JsonDocument.Parse(text).RootElement.GetProperty("status").GetString();
        File.WriteAllText("answer.txt", status);
        return text;
    }
}
`,
  project: { 'Shop.sln': '', 'src/Shop/Shop.csproj': '' },
  written: {
    'CL-GATE': [
      [TEST, '// using Shop.Ai;', 'using Shop.Ai;'],
      [TEST, 'public void Answers', 'public async Task Answers'],
      [TEST, '// var text = await', 'var text = await'],
      [
        TEST,
        'throw new NotImplementedException("Not written yet");',
        'Assert.Contains("ok", text);',
      ],
    ],
    'CL-EVAL': [
      [EVAL, '// using Shop.Ai;', 'using Shop.Ai;'],
      [EVAL, '// return Ask.AskAsync(', 'return Ask.AskAsync('],
      [
        EVAL,
        '        throw new NotImplementedException("Not written yet");\n',
        '',
      ],
    ],
    'CL-TYPE': [
      [FILE, TYPE, ''],
      [
        FILE,
        '    public static async Task<string>',
        `${TYPE.replace('ReplaceWithYourFields', 'Status').replace(/^ {4}/gm, '')}
    public static async Task<string>`,
      ],
      [FILE, '// var options', 'var options'],
      [FILE, '// var answer', 'var answer'],
      [
        FILE,
        '        var status = JsonDocument.Parse(text).RootElement.GetProperty("status").GetString();\n',
        '',
      ],
      [FILE, '"answer.txt", status)', '"answer.txt", answer.Status)'],
    ],
    'LR7-context-budget': [],
    'LR7-retry': [
      [FILE, `\n        ${CALL}        // AFTER`, '\n        // AFTER'],
      [
        FILE,
        '        for (var attempt',
        '        var text = "";\n        for (var attempt',
      ],
      [
        FILE,
        `                throw new NotImplementedException("Not written yet");
`,
        `                ${CALL.replace('var text', 'text').replaceAll('\n        ', '\n                ')}                JsonDocument.Parse(text);
                break;
`,
      ],
    ],
  },
  packages: ['xunit'],
  names: [
    {
      file: FILE,
      code: 'namespace Shop.Ai;\n\npublic static class Ask { }\n',
      project: { 'Shop.sln': '', 'src/Shop/Shop.csproj': '' },
      test: TEST,
      eval: EVAL,
      holds: [
        '//   dotnet new xunit -o tests/Shop.Tests\n',
        '//   dotnet add tests/Shop.Tests reference src/Shop\n',
        '//   dotnet sln add tests/Shop.Tests\n',
        '\n// using Shop.Ai;\n',
        'public class AskTests\n',
        '// var text = await Ask.AskAsync(',
        'actions/setup-dotnet@v6',
        '- run: dotnet test',
        '// Run it with: dotnet test tests/Shop.Tests -e RUN_EVALS=1 --filter AskEval\n',
        '// return Ask.AskAsync(',
        '"evals/Ask.json"',
      ],
    },
    {
      // The project has its tests already.
      file: 'api/src/Shop/order-ask.cs',
      code: 'namespace Shop.Orders\n{\n    public class OrderAsk\n    {\n    }\n}\n',
      project: {
        'api/Shop.slnx': '',
        'api/src/Shop/Shop.csproj': '',
        'api/test/Shop.UnitTests/Shop.UnitTests.csproj': '',
        'api/test/Web.Tests/Web.Tests.csproj': '',
      },
      test: 'api/test/Shop.UnitTests/OrderAskTests.cs',
      eval: 'api/test/Shop.UnitTests/OrderAskEval.cs',
      holds: [
        '// Needs xunit (tried with 2.9).\n',
        '\n// using Shop.Orders;\n',
        'public class OrderAskTests\n',
        '- run: dotnet test\n        working-directory: api',
        '// Run it in api with: dotnet test test/Shop.UnitTests -e RUN_EVALS=1 --filter OrderAskEval\n',
      ],
    },
    {
      file: 'Ask.cs',
      code: 'public static class Ask { }\n',
      project: { 'App.csproj': '' },
      test: 'tests/App.Tests/AskTests.cs',
      eval: 'tests/App.Tests/AskEval.cs',
      holds: [
        '//   dotnet add tests/App.Tests reference .\n',
        'Compile Remove="tests/**"',
        'using Xunit;\n\npublic class',
        '- run: dotnet test tests/App.Tests',
      ],
    },
    {
      // It is a program, with its code in no class.
      file: 'src/Shop/Program.cs',
      code: 'using OpenAI;\n\nConsole.WriteLine("Hi");\n',
      project: { 'src/Shop/Shop.csproj': '' },
      test: 'src/Shop/Program.cs:1',
      eval: 'src/Shop/Program.cs:1',
      holds: ['in no class', 'same answer'],
    },
    {
      file: FILE,
      code: 'namespace Shop.Ai;\n\npublic static class Ask { }\n',
      test: `${FILE}:1`,
      eval: `${FILE}:1`,
      holds: ['the .csproj or the text of this file', 'same answer'],
    },
  ],
};
