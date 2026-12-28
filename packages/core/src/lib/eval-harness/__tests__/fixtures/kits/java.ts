import { indented, type KitRows, uncomment } from './rows';

const CALL = `var params = ChatCompletionCreateParams.builder().model("qwen3:8b").addUserMessage(prompt).build();
        String text = client.chat().completions().create(params).choicesOrThrow().get(0).messageOrThrow().contentOrThrow();
`;
const FILE = 'core/src/main/java/shop/Ask.java';
const TEST = 'core/src/test/java/shop/Ask0d98d36cTest.java';
const EVAL = 'core/src/test/java/shop/Ask0d98d36cEval.java';

const SHAPE = '        record Answer(String replaceWithYourFields) {}\n';
const CHECK = [
  'Answer answer;',
  'try {',
  '    answer = JsonMapper.builder()',
  '        .enable(',
  '            DeserializationFeature.FAIL_ON_NULL_CREATOR_PROPERTIES,',
  '            DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)',
  '        .withCoercionConfig(LogicalType.Textual, textField -> textField',
  '            .setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)',
  '            .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)',
  '            .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail))',
  '        .build()',
  '        .readValue(text, Answer.class);',
  '} catch (JsonProcessingException e) {',
  '    throw new IllegalStateException("The answer does not fit: " + text, e);',
  '}',
  'if (answer == null) throw new IllegalStateException("The answer is null.");',
];
const ABOVE =
  '        // Put the record Answer above the loop, and this line for the code below it:\n';

export const java: KitRows = {
  language: 'java',
  file: FILE,
  code: `package shop;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.cfg.CoercionAction;
import com.fasterxml.jackson.databind.cfg.CoercionInputShape;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.fasterxml.jackson.databind.type.LogicalType;
import com.openai.client.OpenAIClient;
import com.openai.client.okhttp.OpenAIOkHttpClient;
import com.openai.models.chat.completions.ChatCompletionCreateParams;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

public class Ask {
    static OpenAIClient client =
        OpenAIOkHttpClient.builder().baseUrl("http://localhost:11434/v1").apiKey("none").build();

    // BESIDE
    public static String ask(String prompt) throws IOException {
        // BEFORE
        ${CALL}        // AFTER
        String status = new ObjectMapper().readTree(text).get("status").asText();
        Files.writeString(Path.of("answer.txt"), status);
        return text;
    }
}
`,
  project: { 'settings.gradle': 'include "core"\n', 'core/build.gradle': '' },
  written: {
    'CL-GATE': [
      [TEST, '// String text = Ask.ask(', 'String text = Ask.ask('],
      [
        TEST,
        'void answersWithAFakeModel() {',
        'void answersWithAFakeModel() throws Exception {',
      ],
      [
        TEST,
        'fail("Not written yet");',
        'if (!text.contains("ok")) fail(text);',
      ],
    ],
    'CL-EVAL': [
      [EVAL, '// return Ask.ask(', 'return Ask.ask('],
      [
        EVAL,
        '        throw new UnsupportedOperationException("Not written yet");\n',
        '',
      ],
    ],
    'CL-TYPE': [
      ...uncomment(FILE, CHECK),
      [
        FILE,
        '        String status = new ObjectMapper().readTree(text).get("status").asText();\n',
        '',
      ],
      [
        FILE,
        'answer.txt"), status)',
        'answer.txt"), answer.replaceWithYourFields())',
      ],
    ],
    'LR7-context-budget': [
      [
        FILE,
        'addUserMessage(prompt)',
        'addUserMessage(fitToContext(prompt, 3000))',
      ],
    ],
    'LR7-retry': [
      [FILE, `        ${CALL}`, ''],
      [FILE, SHAPE, ''],
      [FILE, indented('        ', CHECK), ''],
      [FILE, ABOVE, `${SHAPE}${ABOVE}`],
      ...uncomment(FILE, ['Answer answer = null;']),
      [
        FILE,
        '                throw new UnsupportedOperationException("Not written yet");\n',
        '',
      ],
      [
        FILE,
        '// String text = the answer of your own call;\n',
        CALL.replaceAll('\n        ', '\n                '),
      ],
      [
        FILE,
        '                // answer = the check of that answer, without "Answer answer;"\n',
        indented('                ', CHECK.slice(1)),
      ],
      ...uncomment(FILE, ['break;']),
      [FILE, 'return text;', 'return answer.replaceWithYourFields();'],
    ],
  },
  packages: ['junit-jupiter', 'jackson-databind'],
  names: [
    {
      file: FILE,
      code: 'package shop;\n\npublic class Ask {}\n',
      project: { 'settings.gradle.kts': '', 'core/build.gradle.kts': '' },
      test: TEST,
      eval: EVAL,
      holds: [
        '\npackage shop;\n',
        'class Ask0d98d36cTest {',
        '// String text = Ask.ask(',
        // Without it, Gradle 9 starts no test.
        'testRuntimeOnly("org.junit.platform:junit-platform-launcher")',
        'actions/setup-java@v6',
        '- run: ./gradlew test',
        '// Run it with: RUN_EVALS=1 ./gradlew :core:test --tests Ask0d98d36cEval --rerun\n',
        'class Ask0d98d36cEval {',
        '// return Ask.ask(',
        // From the folder of the module, where the tests run.
        'new File("../evals/core--src--main--java--shop--Ask-ddb1d6d2.json")',
      ],
    },
    {
      // Maven builds all modules from the outermost folder.
      file: 'services/shop/core/src/main/java/com/example/shop/ai/OrderAsk.java',
      code: '// Asks about an order.\npackage com.example.shop.ai;\n\nclass OrderAsk {}\n',
      project: {
        'services/shop/pom.xml': '',
        'services/shop/core/pom.xml': '',
      },
      test: 'services/shop/core/src/test/java/com/example/shop/ai/OrderAskDdc3757dTest.java',
      eval: 'services/shop/core/src/test/java/com/example/shop/ai/OrderAskDdc3757dEval.java',
      holds: [
        '\npackage com.example.shop.ai;\n',
        'class OrderAskDdc3757dTest {',
        '- run: mvn -B test\n        working-directory: "services/shop"',
        '// Run it in services/shop with: RUN_EVALS=1 mvn test -Dtest=OrderAskDdc3757dEval -pl core -am',
        'new File("../evals/core--src--main--java--com--example--shop--ai--OrderAsk-670db51c.json")',
      ],
    },
    {
      file: 'src/main/java/Ask.java',
      code: 'public class Ask {}\n',
      test: 'src/test/java/Ask0d98d36cTest.java',
      eval: 'src/test/java/Ask0d98d36cEval.java',
      holds: [
        '\nimport static',
        '- run: ./gradlew test # with Maven: mvn -B test',
        ' ./gradlew test --tests Ask0d98d36cEval --rerun\n// or, with Maven: RUN_EVALS=1 mvn test -Dtest=Ask0d98d36cEval\n',
        'new File("evals/src--main--java--Ask-fdb4562b.json")',
      ],
    },
    {
      file: 'src/main/java/shop/order-ask.java',
      code: 'package shop;\n\nrecord Answer(String text) {}\n\nclass OrderAsk {}\n',
      test: 'src/test/java/shop/OrderAsk59d0f5f3Test.java',
      eval: 'src/test/java/shop/OrderAsk59d0f5f3Eval.java',
      holds: ['// String text = OrderAsk.ask(', '// return OrderAsk.ask('],
    },
    {
      // Only its build knows where the tests of such a project are.
      file: 'app/shop/Ask.java',
      code: 'package shop;\n\npublic class Ask {}\n',
      test: 'app/shop/Ask.java:1',
      eval: 'app/shop/Ask.java:1',
      holds: ['not in src/main', 'same answer'],
    },
  ],
};
