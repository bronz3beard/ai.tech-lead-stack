import path from 'node:path';

import { type Kit, type KitPlace, NOT_WRITTEN, packageOf, pascal } from './kit';

/** The folder of a module, and where its tests go: beside its code, in the same
 * package. Null when the file is not where Gradle and Maven look for code, or
 * when its text is not at hand. */
function moduleOf(place: KitPlace) {
  const found = /^(?:(.+)\/)?src\/main\/\w+\//.exec(place.file);
  if (!found || !place.unit) return null;
  const [, module = ''] = found;
  const own = packageOf(place);
  return {
    module,
    own,
    tests: path.posix.join(module, 'src/test/java', own.replaceAll('.', '/')),
  };
}

const NO_MODULE =
  'There is no code here, because this file is not in src/main/java or its package is not known.';

const test: Kit['test'] = (place) => {
  const at = moduleOf(place);
  if (!at) return NO_MODULE;
  const name = `${pascal(place.name)}Test`;
  return [
    {
      path: `${at.tests}/${name}.java`,
      code: `// Needs org.junit.jupiter:junit-jupiter (tried with 5.14 and 6.1), and in Gradle useJUnitPlatform().
${at.own && `package ${at.own};\n\n`}import static org.junit.jupiter.api.Assertions.fail;

import org.junit.jupiter.api.Test;

class ${name} {
    @Test
    void answersWithTheSameModelAnswer() {
        // 1. Call the method to test with a model that always gives the same answer:
        // String text = ${place.name}.ask("a question");
        // 2. Check the result here, in place of this line:
        fail("${NOT_WRITTEN}");
    }
}
`,
    },
  ];
};

const ci: Kit['ci'] = ({ marker }) => [
  'uses: actions/setup-java@v6\nwith: { distribution: temurin, java-version: 21 } # the version of this project',
  `run: ${marker === 'pom.xml' ? 'mvn -B test' : `./gradlew test${marker ? '' : ' # with Maven: mvn -B test'}`}`,
];

export const java: Kit = {
  project: /^(?:pom\.xml|(?:settings|build)\.gradle(?:\.kts)?)$/,
  outermost: true,
  shape: {
    needs: `Java 16 or newer and com.fasterxml.jackson.core:jackson-databind (tried with 2.21;
the clients of OpenAI and Anthropic bring it), with
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;`,
    fields: 'record Answer(String replaceWithYourFields) {}',
    // Without the two settings Jackson fills a missing field with null or 0.
    check: `Answer answer;
try {
    answer = new ObjectMapper()
        .enable(
            DeserializationFeature.FAIL_ON_NULL_CREATOR_PROPERTIES,
            DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
        .readValue(text, Answer.class);
} catch (JsonProcessingException e) {
    throw new IllegalStateException("The answer does not fit: " + text, e);
}`,
  },
  limit: `int maxTokens = 3000;
if (prompt.length() > maxTokens * 4)
    throw new IllegalArgumentException(
        "The input has " + prompt.length() + " characters; " + maxTokens + " tokens are about " + maxTokens * 4 + ".");`,
  retry: `for (int attempt = 1; attempt <= 2; attempt++) {
    try {
        throw new UnsupportedOperationException("${NOT_WRITTEN}");
        // text = the answer of your own call
        // answer = the check of that answer
        // break;
    } catch (IllegalStateException e) { // what the check throws when the answer does not fit
        if (attempt == 2) throw e;
    }
}`,
  test,
  ci,
  eval: () => '',
};
