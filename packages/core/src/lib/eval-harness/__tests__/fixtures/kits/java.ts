import type { KitRows } from './rows';

const CALL = `var params = ChatCompletionCreateParams.builder().model("qwen3:8b").addUserMessage(prompt).build();
        String text = client.chat().completions().create(params).choicesOrThrow().get(0).messageOrThrow().contentOrThrow();
`;
const FILE = 'core/src/main/java/shop/Ask.java';
const TEST = 'core/src/test/java/shop/AskTest.java';

export const java: KitRows = {
  language: 'java',
  file: FILE,
  code: `package shop;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.openai.client.OpenAIClient;
import com.openai.client.okhttp.OpenAIOkHttpClient;
import com.openai.models.chat.completions.ChatCompletionCreateParams;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

public class Ask {
    static OpenAIClient client =
        OpenAIOkHttpClient.builder().baseUrl("http://localhost:11434/v1").apiKey("none").build();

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
        'void answersWithTheSameModelAnswer() {',
        'void answersWithTheSameModelAnswer() throws Exception {',
      ],
      [
        TEST,
        'fail("Not written yet");',
        'if (!text.contains("ok")) fail(text);',
      ],
    ],
    'CL-EVAL': [],
    'CL-TYPE': [
      [
        FILE,
        'record Answer(String replaceWithYourFields)',
        'record Answer(String status)',
      ],
      ...[
        'Answer answer;',
        'try {',
        '    answer = new ObjectMapper()',
        '        .enable(',
        '            DeserializationFeature.FAIL_ON_NULL_CREATOR_PROPERTIES,',
        '            DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)',
        '        .readValue(text, Answer.class);',
        '} catch (JsonProcessingException e) {',
        '    throw new IllegalStateException("The answer does not fit: " + text, e);',
        '}\n',
      ].map((line) => [FILE, `// ${line}`, line] as const),
      [
        FILE,
        '        String status = new ObjectMapper().readTree(text).get("status").asText();\n',
        '',
      ],
      [FILE, 'answer.txt"), status)', 'answer.txt"), answer.status())'],
    ],
    'LR7-context-budget': [],
    'LR7-retry': [
      [FILE, `\n        ${CALL}        // AFTER`, '\n        // AFTER'],
      [
        FILE,
        '        for (int attempt',
        '        String text = "";\n        for (int attempt',
      ],
      [
        FILE,
        `                throw new UnsupportedOperationException("Not written yet");
`,
        `                ${CALL.replace('String text', 'text').replaceAll('\n        ', '\n                ')}                if (!text.startsWith("{")) throw new IllegalStateException(text);
                break;
`,
      ],
    ],
  },
  names: [
    {
      file: FILE,
      code: 'package shop;\n\npublic class Ask {}\n',
      project: { 'settings.gradle.kts': '', 'core/build.gradle.kts': '' },
      test: TEST,
      eval: `${FILE}:1`,
      holds: [
        '\npackage shop;\n',
        'class AskTest {',
        '// String text = Ask.ask(',
        'actions/setup-java@v6',
        '- run: ./gradlew test',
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
      test: 'services/shop/core/src/test/java/com/example/shop/ai/OrderAskTest.java',
      eval: 'services/shop/core/src/main/java/com/example/shop/ai/OrderAsk.java:1',
      holds: [
        '\npackage com.example.shop.ai;\n',
        'class OrderAskTest {',
        '- run: mvn -B test\n        working-directory: services/shop',
      ],
    },
    {
      file: 'src/main/java/Ask.java',
      code: 'public class Ask {}\n',
      test: 'src/test/java/AskTest.java',
      eval: 'src/main/java/Ask.java:1',
      holds: [
        '\nimport static',
        '- run: ./gradlew test # with Maven: mvn -B test',
      ],
    },
    {
      // Only its build knows where the tests of such a project are.
      file: 'app/shop/Ask.java',
      code: 'package shop;\n\npublic class Ask {}\n',
      test: 'app/shop/Ask.java:1',
      eval: 'app/shop/Ask.java:1',
      holds: ['not in src/main/java', 'same answer'],
    },
  ],
};
