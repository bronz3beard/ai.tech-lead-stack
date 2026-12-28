import path from 'node:path';

import { NOT_WRITTEN } from '../not-written';
import {
  type Kit,
  type KitPlace,
  ownerOf,
  packageOf,
  pascal,
  runWith,
  TOO_FEW,
} from './kit';

/** `Shop.Tests`, `ShopTests`, `Shop.UnitTests`, `shop.tests`, but not `Contest`:
 * the word starts with a capital or after a sign. */
const TESTS =
  /(?:(?:^|[\W_])(?:[Uu]nit|[Ii]ntegration)?[Tt]|(?:Unit|Integration)?T)ests?$/;

/** The solution, when `dotnet` asks which file of the folder is meant. */
const solutionOf = ({ marker, sources }: KitPlace) =>
  sources.filter(({ file }) => /^[^/]+\.(?:slnx?|csproj)$/.test(file)).length >
  1
    ? ` ${marker}`
    : '';

/** The project files that a project file refers to. */
const referencesOf = ({ file, text }: { file: string; text: string }) =>
  [...text.matchAll(/<ProjectReference\s[^<>]*?\bInclude="([^"]+)"/g)].map(
    (m) => path.posix.join(path.posix.dirname(file), m[1].replaceAll('\\', '/'))
  );

/** The project that holds the tests of a file, and the commands that make it
 * when there is none; null when the project of the file is not known. */
function testsOf(place: KitPlace) {
  const { file, sources, folder: root, marker } = place;
  const projects = sources
    .filter((s) => s.file.endsWith('.csproj'))
    .map((s) => ({ ...path.posix.parse(s.file), ...s }));
  const [own] = projects
    .filter(
      ({ dir, name }) =>
        !TESTS.test(name) && (!dir || file.startsWith(`${dir}/`))
    )
    .sort((a, b) => b.dir.length - a.dir.length);
  if (!own) return null;
  const tests = projects.filter(({ name }) => TESTS.test(name));
  // One file can have two names from a folder below the repository.
  const inRepo = (below: string) => path.posix.join(root, below);
  const found =
    // Outside of this folder, another project can have the same name.
    tests.find(
      ({ name, file: at }) =>
        name.replace(TESTS, '') === own.name && !at.startsWith('../')
    ) ??
    tests.find((project) =>
      referencesOf(project).some((used) => inRepo(used) === inRepo(own.file))
    );
  if (found) return { folder: found.dir, needs: '' };
  const folder = `tests/${own.name}.Tests`;
  const make = [
    `dotnet new xunit -o ${folder}`,
    `dotnet add ${folder} reference ${own.dir || '.'}`,
    ...(marker ? [`dotnet sln${solutionOf(place)} add ${folder}`] : []),
    // A project takes every .cs file below its folder.
    ...(own.dir
      ? []
      : [
          `and put <ItemGroup><Compile Remove="tests/**" /></ItemGroup> in ${own.base}`,
        ]),
  ];
  return {
    folder,
    needs: ` in a test project of its own. Make it first, in ${root || 'the folder of the repository'}:\n${make.map((line) => `//   ${line}`).join('\n')}`,
  };
}

const NO_PROJECT =
  'There is no code here, because the .csproj or the text of this file was not found.';
const NO_CLASS =
  'A test cannot call code that is in no class: first move this call to a method of a class.';

/** The start of a test file, or why there can be none. */
function startOf(place: KitPlace) {
  const at = testsOf(place);
  if (!at || !place.unit) return NO_PROJECT;
  if (!place.type && place.unit.names.length === 0) return NO_CLASS;
  const own = packageOf(place);
  return {
    ...at,
    needs: `// Needs xunit (tried with 2.9)${at.needs || '.'}\n`,
    open:
      own &&
      `// Open the namespace of the class that makes the call:\n// using ${own};\n`,
  };
}

export const csharp: Kit = {
  project: /\.slnx?$/,
  reads: /\.csproj$/,
  shape: {
    needs: `using System.Text.Json; and .NET 9 or newer (on 7 and 8, leave out
RespectNullableAnnotations; null then gets through).
The type below goes in the class, outside of this method.`,
    fields: `record Answer
{
    public required string ReplaceWithYourFields { get; init; }
}`,
    // Without \`required\` a missing field is null or 0.
    check: `var options = new JsonSerializerOptions(JsonSerializerDefaults.Web) { RespectNullableAnnotations = true };
var answer = JsonSerializer.Deserialize<Answer>(text, options) ?? throw new JsonException("The answer is null.");`,
  },
  limit: {
    code: `/// <summary>Stops when a text is too long: a local model cuts it without saying so.</summary>
static string FitToContext(string text, int maxTokens)
{
    if (text.Length > maxTokens * 4)
        throw new ArgumentException($"The input has {text.Length} characters; {maxTokens} tokens are about {maxTokens * 4}.");
    return text;
}
`,
    inClass: true,
    use: '  FitToContext(prompt, 3000) in place of prompt',
  },
  retry: `// Needs: using System.Text.Json;
// Put this line above the loop, for the code below it:
// Answer answer = null!;
for (var attempt = 1; attempt <= 2; attempt++)
{
    try
    {
        throw new NotImplementedException("${NOT_WRITTEN}");
        // var text = the answer of your own call;
        // answer = the check of that answer, without "var"
        // break;
    }
    catch (JsonException) when (attempt == 1)
    {
        // The answer does not fit: once more.
    }
}`,
  names: (place) => [solutionOf(place).trim(), testsOf(place)?.folder ?? ''],
  test: (place) => {
    const start = startOf(place);
    if (typeof start === 'string') return start;
    const name = `${pascal(place.evalName)}Tests`;
    return [
      {
        path: `${start.folder}/${name}.cs`,
        code: `${start.needs}using System;
using Xunit;
${start.open}
public class ${name}
{
    [Fact]
    public void AnswersWithAFakeModel()
    {
        // Call the method to test with a model that always gives the same answer
        // (to await it, write "async Task" in place of "void"):
        // var text = await ${ownerOf(place)}.AskAsync("a question");
        // Check the result here, in place of this line:
        throw new NotImplementedException("${NOT_WRITTEN}");
    }
}
`,
      },
    ];
  },
  ci: (place) => ({
    setup:
      'actions/setup-dotnet@v6\nwith: { dotnet-version: 10.x } # the version of this project',
    steps: [
      `dotnet test${place.marker ? solutionOf(place) : ` ${testsOf(place)?.folder ?? 'tests'}`}`,
    ],
  }),
  eval: (place) => {
    const start = startOf(place);
    if (typeof start === 'string') return start;
    const name = `${pascal(place.evalName)}Eval`;
    return [
      {
        path: `${start.folder}/${name}.cs`,
        code: `${start.needs}// ${runWith(place, `dotnet test ${start.folder} -e RUN_EVALS=1 --filter ${name}`)}
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Xunit;
${start.open}
public class ${name}
{
    static Task<string> Answer(string question)
    {
        // Call the method that makes the model call here, in place of the line that stops:
        // return ${ownerOf(place)}.AskAsync(question);
        throw new NotImplementedException("${NOT_WRITTEN}");
    }

    record Case(string Id, string Input, string[] Must, string[] MustNot);

    /// <summary>[RunEvals.Fact] calls the real model, so a run of all tests leaves it out.</summary>
    static class RunEvals
    {
        public class FactAttribute : Xunit.FactAttribute
        {
            public FactAttribute()
            {
                if (Environment.GetEnvironmentVariable("RUN_EVALS") != "1") Skip = "It runs with RUN_EVALS=1.";
            }
        }
    }

    [RunEvals.Fact]
    public async Task KnownCases()
    {
        // Write your own cases in this file. It is looked for from each folder above the tests:
        var file = "${path.posix.join(place.folder, place.cases)}";
        var folder = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(folder.FullName, file)))
            folder = folder.Parent ?? throw new FileNotFoundException(file);
        var json = File.ReadAllText(Path.Combine(folder.FullName, file));
        var cases = JsonSerializer.Deserialize<Case[]>(json, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.True(cases?.Length >= 3 && cases.All(c => c.Must.Length > 0), "${TOO_FEW}");
        var failed = new List<string>();
        foreach (var c in cases)
        {
            var text = await Answer(c.Input);
            bool Has(string word) => text.Contains(word, StringComparison.OrdinalIgnoreCase);
            if (!c.Must.All(Has) || c.MustNot.Any(Has)) failed.Add($"FAIL {c.Id}: {text}");
        }
        Assert.True(failed.Count == 0, string.Join("\\n", failed));
    }
}
`,
      },
    ];
  },
};
