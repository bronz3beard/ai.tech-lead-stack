import { indented, type KitRows, uncomment } from './rows';

const CALL = `ChatCompletion completion = await Client.CompleteChatAsync(prompt);
        var text = completion.Content[0].Text;
`;
const SHAPE = `        record Answer
        {
            public required string ReplaceWithYourFields { get; init; }
        }
`;
const CHECK = [
  'var options = new JsonSerializerOptions(JsonSerializerDefaults.Web) { RespectNullableAnnotations = true };',
  'var answer = JsonSerializer.Deserialize<Answer>(text, options) ?? throw new JsonException("The answer is null.");',
];
const FILE = 'src/Shop/Ai/Ask.cs';
const TEST = 'tests/Shop.Tests/SrcShopAiAskF3f15899Tests.cs';
const EVAL = 'tests/Shop.Tests/SrcShopAiAskF3f15899Eval.cs';

/** A project that uses the one in `src/<name>`, as `dotnet add reference` writes
 * it. */
const using = (name: string) =>
  `<Project Sdk="Microsoft.NET.Sdk">
  <ItemGroup>
    <ProjectReference Include="..\\..\\src\\${name}\\${name}.csproj" />
  </ItemGroup>
</Project>
`;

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

    // BESIDE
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
      [FILE, SHAPE, ''],
      [
        FILE,
        '    public static async Task<string>',
        `${SHAPE.replace(/^ {4}/gm, '')}
    public static async Task<string>`,
      ],
      ...uncomment(FILE, CHECK),
      [
        FILE,
        '        var status = JsonDocument.Parse(text).RootElement.GetProperty("status").GetString();\n',
        '',
      ],
      [
        FILE,
        '"answer.txt", status)',
        '"answer.txt", answer.ReplaceWithYourFields)',
      ],
    ],
    'LR7-context-budget': [
      [
        FILE,
        'CompleteChatAsync(prompt)',
        'CompleteChatAsync(FitToContext(prompt, 3000))',
      ],
    ],
    'LR7-retry': [
      [FILE, `        ${CALL}`, ''],
      [FILE, indented('        ', CHECK), ''],
      ...uncomment(FILE, ['Answer answer = null!;']),
      [
        FILE,
        '                throw new NotImplementedException("Not written yet");\n',
        '',
      ],
      [
        FILE,
        '// var text = the answer of your own call;\n',
        CALL.replaceAll('\n        ', '\n                '),
      ],
      [
        FILE,
        '                // answer = the check of that answer, without "var"\n',
        indented('                ', CHECK).replace('var answer', 'answer'),
      ],
      ...uncomment(FILE, ['break;']),
      [FILE, 'return text;', 'return answer.ReplaceWithYourFields;'],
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
        'Make it first, in the folder of the repository:\n//   dotnet new xunit -o tests/Shop.Tests\n',
        '//   dotnet add tests/Shop.Tests reference src/Shop\n',
        '//   dotnet sln add tests/Shop.Tests\n',
        '\n// using Shop.Ai;\n',
        'public class SrcShopAiAskF3f15899Tests\n',
        '// var text = await Ask.AskAsync(',
        'actions/setup-dotnet@v6',
        '- run: dotnet test',
        '// Run it with: dotnet test tests/Shop.Tests -e RUN_EVALS=1 --filter SrcShopAiAskF3f15899Eval\n',
        '// return Ask.AskAsync(',
        '"evals/src--Shop--Ai--Ask-f3f15899.json"',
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
      test: 'api/test/Shop.UnitTests/SrcShopOrderAskE97fd33bTests.cs',
      eval: 'api/test/Shop.UnitTests/SrcShopOrderAskE97fd33bEval.cs',
      holds: [
        '// Needs xunit (tried with 2.9).\n',
        '\n// using Shop.Orders;\n',
        '// var text = await OrderAsk.AskAsync(',
        '// return OrderAsk.AskAsync(',
        'public class SrcShopOrderAskE97fd33bTests\n',
        '- run: dotnet test\n        working-directory: "api"',
        '// Run it in api with: dotnet test test/Shop.UnitTests -e RUN_EVALS=1 --filter SrcShopOrderAskE97fd33bEval\n',
      ],
    },
    {
      // Its class has another name than its file, and is not the first type.
      file: 'src/Shop/chat.service.cs',
      code: 'namespace Shop;\n\npublic record Answer(string Text);\npublic interface IBot { }\npublic class Assistant : IBot { public string Ask(string q) => q; }\n',
      line: 5,
      project: { 'Shop.sln': '', 'src/Shop/Shop.csproj': '' },
      test: 'tests/Shop.Tests/SrcShopChatService62300177Tests.cs',
      eval: 'tests/Shop.Tests/SrcShopChatService62300177Eval.cs',
      holds: [
        '// var text = await Assistant.AskAsync(',
        '// return Assistant.AskAsync(',
      ],
    },
    {
      // The only tests here are those of another project.
      file: 'src/Core/Ask.cs',
      code: 'namespace Core;\n\npublic static class Ask { }\n',
      project: {
        'Shop.sln': '',
        'src/Core/Core.csproj': '',
        'src/Web/Web.csproj': '',
        'tests/Web.Tests/Web.Tests.csproj': using('Web'),
      },
      test: 'tests/Core.Tests/SrcCoreAsk1e6331f9Tests.cs',
      eval: 'tests/Core.Tests/SrcCoreAsk1e6331f9Eval.cs',
      holds: [
        '//   dotnet new xunit -o tests/Core.Tests\n',
        '//   dotnet add tests/Core.Tests reference src/Core\n',
        '--filter SrcCoreAsk1e6331f9Eval\n',
      ],
    },
    {
      // Its tests have a name of their own, but they use its project.
      file: 'src/Core/Ask.cs',
      code: 'namespace Core;\n\npublic static class Ask { }\n',
      project: {
        'Shop.sln': '',
        'src/Core/Core.csproj': '',
        'src/Web/Web.csproj': '',
        'tests/Web.Tests/Web.Tests.csproj': using('Web'),
        'tests/AllTests/AllTests.csproj': using('Core'),
      },
      test: 'tests/AllTests/SrcCoreAsk1e6331f9Tests.cs',
      eval: 'tests/AllTests/SrcCoreAsk1e6331f9Eval.cs',
      holds: ['// Needs xunit (tried with 2.9).\n'],
    },
    {
      // The tests of another solution, for a project of the same name.
      file: 'billing/src/Core/Ask.cs',
      code: 'namespace Core;\n\npublic static class Ask { }\n',
      project: {
        'billing/Billing.sln': '',
        'billing/src/Core/Core.csproj': '',
        'web/Web.sln': '',
        'web/src/Core/Core.csproj': '',
        'web/tests/Core.Tests/Core.Tests.csproj': using('Core'),
      },
      test: 'billing/tests/Core.Tests/SrcCoreAsk1e6331f9Tests.cs',
      eval: 'billing/tests/Core.Tests/SrcCoreAsk1e6331f9Eval.cs',
      holds: ['Make it first, in billing:\n'],
    },
    {
      // Its tests stand outside the folder of the solution.
      file: 'src/Core/Ask.cs',
      code: 'namespace Core;\n\npublic static class Ask { }\n',
      project: {
        'src/Core/Core.sln': '',
        'src/Core/Core.csproj': '',
        'tests/Core.Tests/Core.Tests.csproj': using('Core'),
      },
      test: 'tests/Core.Tests/AskC82a9469Tests.cs',
      eval: 'tests/Core.Tests/AskC82a9469Eval.cs',
      holds: [
        'Run it in src/Core with: dotnet test ../../tests/Core.Tests -e',
        // Looked for in each folder above the tests, so up to the repository.
        '"src/Core/evals/Ask-c82a9469.json"',
      ],
    },
    {
      // "Contest" ends in "test", but it holds no tests.
      file: 'src/Contest/Ask.cs',
      code: 'namespace Contest;\n\npublic static class Ask { }\n',
      project: { 'Shop.sln': '', 'src/Contest/Contest.csproj': '' },
      test: 'tests/Contest.Tests/SrcContestAsk595ccd77Tests.cs',
      eval: 'tests/Contest.Tests/SrcContestAsk595ccd77Eval.cs',
      holds: ['//   dotnet add tests/Contest.Tests reference src/Contest\n'],
    },
    {
      file: 'src/shop/Ask.cs',
      code: 'namespace Shop;\n\npublic static class Ask { }\n',
      project: {
        'src/shop/shop.csproj': '',
        'src/shop.contest/shop.contest.csproj': '',
        'test/shop.tests/shop.tests.csproj': '',
      },
      test: 'test/shop.tests/SrcShopAsk4b1d0315Tests.cs',
      eval: 'test/shop.tests/SrcShopAsk4b1d0315Eval.cs',
      holds: ['- run: dotnet test test/shop.tests'],
    },
    {
      file: 'api/src/Shop/Ask.cs',
      code: 'namespace Shop;\n\npublic static class Ask { }\n',
      project: { 'api/Shop.sln': '', 'api/src/Shop/Shop.csproj': '' },
      test: 'api/tests/Shop.Tests/SrcShopAskC0ace2b6Tests.cs',
      eval: 'api/tests/Shop.Tests/SrcShopAskC0ace2b6Eval.cs',
      holds: [
        'Make it first, in api:\n//   dotnet new xunit -o tests/Shop.Tests\n',
      ],
    },
    {
      // With two such files in one folder, dotnet asks which one is meant.
      file: 'Ask.cs',
      code: 'namespace App;\n\npublic static class Ask { }\n',
      project: { 'Shop.sln': '', 'App.csproj': '' },
      test: 'tests/App.Tests/AskC82a9469Tests.cs',
      eval: 'tests/App.Tests/AskC82a9469Eval.cs',
      holds: [
        '- run: dotnet test Shop.sln',
        '//   dotnet sln Shop.sln add tests/App.Tests\n',
        'with: dotnet test tests/App.Tests -e',
      ],
    },
    {
      file: 'Ask.cs',
      code: 'public static class Ask { }\n',
      project: { 'App.csproj': '' },
      test: 'tests/App.Tests/AskC82a9469Tests.cs',
      eval: 'tests/App.Tests/AskC82a9469Eval.cs',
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
