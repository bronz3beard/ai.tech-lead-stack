import path from 'node:path';

import { kotlinClassOf } from '../language-links';
import { NOT_WRITTEN } from '../not-written';
import {
  type Kit,
  type KitPlace,
  nameInPackage,
  ownerOf,
  packageOf,
  runWith,
  TOO_FEW,
} from './kit';
import { fullNameOf } from './type-at';

/** Whether what is set in the folder `dir` also counts for a module. */
const isAbove = (dir: string, module: string) =>
  !dir || `${module}/`.startsWith(`${dir}/`);

/** Where a module has its Java tests. Maven runs only those in the folder that
 * its pom names, or else a pom above it. Null when that name cannot be read. */
function testFolder({ marker, sources }: KitPlace, module: string) {
  const [folder = 'src/test/java'] = sources
    .map(({ file, text }) => ({ ...path.posix.parse(file), text }))
    .filter(
      ({ base, dir }) =>
        marker === 'pom.xml' && base === marker && isAbove(dir, module)
    )
    .sort((a, b) => b.dir.length - a.dir.length)
    .flatMap(({ text }) => {
      // A comment that never ends goes on to the end of the file.
      const pom = text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
      return /<testSourceDirectory>([^<]*)</.exec(pom)?.[1] ?? [];
    })
    .map((name) => name.trim().replace(/^\$\{(?:project\.)?basedir\}\//, ''));
  return /^(?!\/|.*\.\.)[\w./-]+$/.test(folder) ? folder : null;
}

/** What the tests of JUnit 4 need once JUnit 5 is there: without it Maven and
 * Gradle leave them out and stay green. '' when the project has JUnit 5 already
 * and names no JUnit 4, or has this engine. */
function oldTestsOf({ sources }: KitPlace, module: string) {
  const builds = sources
    .filter(({ file }) => {
      const { base, dir } = path.posix.parse(file);
      return (
        base.endsWith('.versions.toml') ||
        (/^pom\.xml$|\.gradle(?:\.kts)?$/.test(base) && isAbove(dir, module))
      );
    })
    .map(({ text }) => text)
    .join('\n')
    // What is left out of a package is not there.
    .replace(/<exclusion>[\s\S]*?(?:<\/exclusion>|$)|\bexclude\b.*/g, '');
  if (builds.includes('junit-vintage-engine')) return '';
  const isSeen =
    /<groupId>\s*junit\s*<|["']junit(?::|["'],\s*["'])junit\b|\bgroup\s*[:=]\s*["']junit["']/.test(
      builds
    );
  if (!isSeen && /junit[.-]jupiter/.test(builds)) return '';
  return `
// ${isSeen ? 'This project has JUnit 4 (junit:junit).' : 'Does this project have tests of JUnit 4 (junit:junit)?'}
// Beside JUnit 5 those tests no longer run, and no error says so, unless you also add
// org.junit.vintage:junit-vintage-engine (tried with 5.14 and 6.1: the version of junit-jupiter).`;
}

/** Gradle 9 has no launcher of its own, and without one it starts no test. */
const junitFor = (place: KitPlace, module: string) =>
  `// Needs org.junit.jupiter:junit-jupiter (tried with 5.14 and 6.1). In Gradle also
// testRuntimeOnly("org.junit.platform:junit-platform-launcher") and useJUnitPlatform().${oldTestsOf(place, module)}`;

const NO_MODULE =
  'There is no code here, because this file is not in src/main or its package is not known.';
const NO_FOLDER =
  'There is no code here, because the folder of the tests, <testSourceDirectory> in the pom.xml, cannot be read.';

/** The folder of a module, and where its tests go: in the same package as its
 * code. A sentence when that is not known. */
function moduleOf(place: KitPlace) {
  const found = /^(?:(.+)\/)?src\/main\/\w+\//.exec(place.file);
  if (!found || !place.unit) return NO_MODULE;
  const [, module = ''] = found;
  const folder = testFolder(place, module);
  if (!folder) return NO_FOLDER;
  const own = packageOf(place);
  return {
    module,
    own,
    tests: path.posix.join(module, folder, own.replaceAll('.', '/')),
  };
}

/** What Java puts before `.ask(`. A Kotlin function in no class is in one that
 * has the name of its file. */
function callerOf(place: KitPlace) {
  const { file, type } = place;
  if (!file.endsWith('.kt')) return ownerOf(place);
  if (!type) return kotlinClassOf(file);
  const name = fullNameOf(type);
  if (type.kind === 'class') return `new ${name}()`;
  return type.kind === 'object' ? `${name}.INSTANCE` : name;
}

const plainCall = ({ unit }: KitPlace) =>
  /\bsuspend\s+fun\b/.test(unit?.lexed.code ?? '')
    ? '// Java cannot call a suspend function: call a plain one here that puts runBlocking around it.\n'
    : '';

const test: Kit['test'] = (place) => {
  const at = moduleOf(place);
  if (typeof at === 'string') return at;
  const name = `${nameInPackage(place)}Test`;
  return [
    {
      path: `${at.tests}/${name}.java`,
      code: `${junitFor(place, at.module)}
${plainCall(place)}${at.own && `package ${at.own};\n\n`}import static org.junit.jupiter.api.Assertions.fail;

import org.junit.jupiter.api.Test;

class ${name} {
    @Test
    void answersWithAFakeModel() {
        // 1. Call the method to test with a model that always gives the same answer:
        // String text = ${callerOf(place)}.ask("a question");
        // 2. Check the result here, in place of this line:
        fail("${NOT_WRITTEN}");
    }
}
`,
    },
  ];
};

const ci: Kit['ci'] = ({ marker }) => ({
  setup:
    'actions/setup-java@v6\nwith: { distribution: temurin, java-version: 21 } # the version of this project',
  steps: [
    marker === 'pom.xml'
      ? 'mvn -B test'
      : `./gradlew test${marker ? '' : ' # with Maven: mvn -B test'}`,
  ],
});

/** One class of a module. Gradle does not see a change in the cases, so it has
 * to be told to run again; without its flag, Maven stops at the first module
 * that has no such class. */
function runOne({
  place,
  module,
  name,
}: {
  place: KitPlace;
  module: string;
  name: string;
}) {
  const others =
    module && ` -pl ${module} -am -Dsurefire.failIfNoSpecifiedTests=false`;
  const maven = `RUN_EVALS=1 mvn test -Dtest=${name}${others}`;
  const task = module && `:${module.replaceAll('/', ':')}:`;
  const gradle = `RUN_EVALS=1 ./gradlew ${task}test --tests ${name} --rerun`;
  if (place.marker === 'pom.xml') return maven;
  return place.marker ? gradle : `${gradle}\n// or, with Maven: ${maven}`;
}

const evalOf: Kit['eval'] = (place) => {
  const at = moduleOf(place);
  if (typeof at === 'string') return at;
  const name = `${nameInPackage(place)}Eval`;
  // Both tools run the tests of a module in its folder.
  const cases = path.posix.relative(at.module, place.cases);
  return [
    {
      path: `${at.tests}/${name}.java`,
      code: `${junitFor(place, at.module)}
// Needs com.fasterxml.jackson.core:jackson-databind (tried with 2.21).
// ${runWith(place, runOne({ place, module: at.module, name }))}
${plainCall(place)}${at.own && `package ${at.own};\n\n`}import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Calls the real model, so a run of all tests leaves it out. */
@EnabledIfEnvironmentVariable(named = "RUN_EVALS", matches = "1")
class ${name} {
    static String answer(String question) throws Exception {
        // 1. Call the method that makes the model call, in place of the line that stops:
        // return ${callerOf(place)}.ask(question);
        throw new UnsupportedOperationException("${NOT_WRITTEN}");
    }

    @TestFactory
    List<DynamicTest> cases() throws Exception {
        List<DynamicTest> tests = new ArrayList<>();
        boolean enough = true;
        // 2. Write your own cases in this file:
        for (JsonNode c : new ObjectMapper().readTree(new File("${cases}"))) {
            enough &= !c.get("must").isEmpty();
            String id = c.get("id").asText();
            tests.add(DynamicTest.dynamicTest(id, () -> {
                String text = answer(c.get("input").asText()).toLowerCase();
                List<String> wrong = new ArrayList<>();
                for (JsonNode word : c.get("must"))
                    if (!text.contains(word.asText().toLowerCase())) wrong.add("missing: " + word);
                for (JsonNode word : c.get("mustNot"))
                    if (text.contains(word.asText().toLowerCase())) wrong.add("not allowed: " + word);
                assertEquals(List.of(), wrong, id + ": " + text);
            }));
        }
        assertTrue(enough && tests.size() >= 3, "${TOO_FEW}");
        return tests;
    }
}
`,
    },
  ];
};

export const java: Kit = {
  project: /^(?:pom\.xml|(?:settings|build)\.gradle(?:\.kts)?)$/,
  reads: /\.gradle(?:\.kts)?$|\.versions\.toml$/,
  outermost: true,
  shape: {
    needs: `Java 16 or newer and com.fasterxml.jackson.core:jackson-databind (tried with 2.21;
the clients of OpenAI and Anthropic bring it), with
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.cfg.CoercionAction;
import com.fasterxml.jackson.databind.cfg.CoercionInputShape;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.databind.type.LogicalType;`,
    fields: 'record Answer(String replaceWithYourFields) {}',
    // Without these settings Jackson fills a missing field with null or 0, and
    // makes a text of a number. It gives null for the answer `null`.
    check: `Answer answer;
try {
    answer = JsonMapper.builder()
        .enable(
            DeserializationFeature.FAIL_ON_NULL_CREATOR_PROPERTIES,
            DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
        .withCoercionConfig(LogicalType.Textual, textField -> textField
            .setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
            .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
            .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail))
        .build()
        .readValue(text, Answer.class);
} catch (JsonProcessingException e) {
    throw new IllegalStateException("The answer does not fit: " + text, e);
}
if (answer == null) throw new IllegalStateException("The answer is null.");`,
  },
  limit: {
    code: `/** Stops when a text is too long: a local model cuts it without saying so. */
private static String fitToContext(String text, int maxTokens) {
    if (text.length() > maxTokens * 4)
        throw new IllegalArgumentException(
            "The input has " + text.length() + " characters; " + maxTokens + " tokens are about " + maxTokens * 4 + ".");
    return text;
}
`,
    inClass: true,
    use: '  fitToContext(prompt, 3000) in place of prompt',
  },
  retry: `// Put the record Answer above the loop, and this line for the code below it:
// Answer answer = null;
for (int attempt = 1; attempt <= 2; attempt++) {
    try {
        throw new UnsupportedOperationException("${NOT_WRITTEN}");
        // String text = the answer of your own call;
        // answer = the check of that answer, without "Answer answer;"
        // break;
    } catch (IllegalStateException e) { // what the check throws when the answer does not fit
        if (attempt == 2) throw e;
    }
}`,
  test,
  ci,
  eval: evalOf,
};

/** Its test and its eval are Java files: a Kotlin project runs them as they are,
 * so there is one text to keep right. */
export const kotlin: Kit = {
  ...java,
  shape: {
    needs: `com.fasterxml.jackson.core:jackson-databind (tried with 2.21; the clients of
OpenAI and Anthropic bring it), with
import com.fasterxml.jackson.annotation.JsonProperty
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonMappingException
import com.fasterxml.jackson.databind.cfg.CoercionAction
import com.fasterxml.jackson.databind.cfg.CoercionInputShape
import com.fasterxml.jackson.databind.json.JsonMapper
import com.fasterxml.jackson.databind.type.LogicalType`,
    fields: `data class Answer(
    @JsonProperty("replaceWithYourFields") val replaceWithYourFields: String,
)`,
    // Kotlin itself refuses null for a String; a missing number would be 0, and a
    // number for a String would become a text.
    check: `val answer = JsonMapper.builder()
    .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
    .withCoercionConfig(LogicalType.Textual) {
        it.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
            .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
            .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)
    }
    .build()
    .readValue(text, Answer::class.java)
    ?: throw JsonMappingException(null, "The answer is null.")`,
  },
  // Private, so that each file of a package can have its own.
  limit: {
    code: `/** Stops when a text is too long: a local model cuts it without saying so. */
private fun fitToContext(text: String, maxTokens: Int): String {
    require(text.length <= maxTokens * 4) {
        "The input has \${text.length} characters; $maxTokens tokens are about \${maxTokens * 4}."
    }
    return text
}
`,
    use: '  fitToContext(prompt, 3000) in place of prompt',
  },
  retry: `// Needs: import com.fasterxml.jackson.core.JsonProcessingException
// Put the class Answer above the loop, and this line for the code below it:
// lateinit var answer: Answer
for (attempt in 1..2) {
    try {
        TODO("${NOT_WRITTEN}")
        // val text = the answer of your own call
        // answer = the check of that answer, without "val"
        // break
    } catch (e: JsonProcessingException) { // what the check throws when the answer does not fit
        if (attempt == 2) throw e
    }
}`,
};
