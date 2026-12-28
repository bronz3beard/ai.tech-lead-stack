import { indented, type KitRows, uncomment } from './rows';

const CALL = `val params = ChatCompletionCreateParams.builder().model("qwen3:8b").addUserMessage(prompt).build()
    val text = client.chat().completions().create(params).choicesOrThrow()[0].messageOrThrow().contentOrThrow()
`;
const FILE = 'core/src/main/kotlin/shop/Ask.kt';
// Java files, which a Kotlin project runs as they are.
const TEST = 'core/src/test/java/shop/AskF6d164fcTest.java';
const EVAL = 'core/src/test/java/shop/AskF6d164fcEval.java';

const SHAPE = `    data class Answer(
        @JsonProperty("replaceWithYourFields") val replaceWithYourFields: String,
    )
`;
const CHECK = [
  'val answer = JsonMapper.builder()',
  '    .enable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)',
  '    .withCoercionConfig(LogicalType.Textual) {',
  '        it.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)',
  '            .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)',
  '            .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail)',
  '    }',
  '    .build()',
  '    .readValue(text, Answer::class.java)',
  '    ?: throw JsonMappingException(null, "The answer is null.")',
];
const ABOVE =
  '    // Put the class Answer above the loop, and this line for the code below it:\n';

const testsIn = (folder: string) =>
  `<project><build>
  <testSourceDirectory>${folder}</testSourceDirectory>
</build></project>
`;

export const kotlin: KitRows = {
  language: 'kotlin',
  file: FILE,
  code: `package shop

import com.fasterxml.jackson.annotation.JsonProperty
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonMappingException
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.cfg.CoercionAction
import com.fasterxml.jackson.databind.cfg.CoercionInputShape
import com.fasterxml.jackson.databind.json.JsonMapper
import com.fasterxml.jackson.databind.type.LogicalType
import com.openai.client.okhttp.OpenAIOkHttpClient
import com.openai.models.chat.completions.ChatCompletionCreateParams
import java.io.File

val client = OpenAIOkHttpClient.builder().baseUrl("http://localhost:11434/v1").apiKey("none").build()

// BESIDE
fun ask(prompt: String): String {
    // BEFORE
    ${CALL}    // AFTER
    val status = ObjectMapper().readTree(text).get("status").asText()
    File("answer.txt").writeText(status)
    return text
}
`,
  project: {
    'settings.gradle.kts': 'include("core")\n',
    'core/build.gradle.kts': '',
  },
  written: {
    'CL-GATE': [
      [TEST, '// String text = AskKt.ask(', 'String text = AskKt.ask('],
      [
        TEST,
        'fail("Not written yet");',
        'if (!text.contains("ok")) fail(text);',
      ],
    ],
    'CL-EVAL': [
      [EVAL, '// return AskKt.ask(', 'return AskKt.ask('],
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
        '    val status = ObjectMapper().readTree(text).get("status").asText()\n',
        '',
      ],
      [FILE, 'writeText(status)', 'writeText(answer.replaceWithYourFields)'],
    ],
    'LR7-context-budget': [
      [
        FILE,
        'addUserMessage(prompt)',
        'addUserMessage(fitToContext(prompt, 3000))',
      ],
    ],
    'LR7-retry': [
      [FILE, `    ${CALL}`, ''],
      [FILE, SHAPE, ''],
      [FILE, indented('    ', CHECK), ''],
      [FILE, ABOVE, `${SHAPE}${ABOVE}`],
      ...uncomment(FILE, ['lateinit var answer: Answer']),
      [FILE, '            TODO("Not written yet")\n', ''],
      [
        FILE,
        '// val text = the answer of your own call\n',
        CALL.replaceAll('\n    ', '\n            '),
      ],
      [
        FILE,
        '            // answer = the check of that answer, without "val"\n',
        indented('            ', CHECK).replace('val answer', 'answer'),
      ],
      ...uncomment(FILE, ['break']),
      [FILE, 'return text', 'return answer.replaceWithYourFields'],
    ],
  },
  packages: ['junit-jupiter', 'jackson-databind'],
  names: [
    {
      file: FILE,
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: { 'settings.gradle.kts': '', 'core/build.gradle.kts': '' },
      test: TEST,
      eval: EVAL,
      holds: [
        '\npackage shop;\n',
        'class AskF6d164fcTest {',
        '// String text = AskKt.ask(',
        '- run: ./gradlew test',
        './gradlew :core:test --tests AskF6d164fcEval --rerun\n',
        '// return AskKt.ask(',
        'new File("../evals/core--src--main--kotlin--shop--Ask-ce6b5a1d.json")',
      ],
    },
    {
      // The folder of a Kotlin file can leave out the first parts of its package.
      file: 'app/src/main/kotlin/ai/order-ask.kt',
      code: 'package com.example.shop.ai\n\nsuspend fun ask(prompt: String) = prompt\n',
      project: { 'app/pom.xml': '' },
      test: 'app/src/test/java/com/example/shop/ai/OrderAskDfb48395Test.java',
      eval: 'app/src/test/java/com/example/shop/ai/OrderAskDfb48395Eval.java',
      holds: [
        '\npackage com.example.shop.ai;\n',
        '// String text = Order_askKt.ask(',
        '// Java cannot call a suspend function',
        '- run: mvn -B test\n        working-directory: "app"',
        'Run it in app with: RUN_EVALS=1 mvn test -Dtest=OrderAskDfb48395Eval\n',
      ],
    },
    {
      file: 'src/main/java/shop/Ask.kt',
      code: 'package shop\n\nclass Ask { fun ask(prompt: String) = prompt }\n',
      line: 3,
      project: { 'build.gradle.kts': '' },
      test: 'src/test/java/shop/AskF6d164fcTest.java',
      eval: 'src/test/java/shop/AskF6d164fcEval.java',
      holds: ['// String text = new Ask().ask(', '// return new Ask().ask('],
    },
    {
      file: 'src/main/kotlin/shop/Ask.kt',
      code: 'package shop\n\nclass Client\n\nobject Ask { fun ask(prompt: String) = prompt }\n',
      line: 5,
      project: { 'build.gradle.kts': '' },
      test: 'src/test/java/shop/AskF6d164fcTest.java',
      eval: 'src/test/java/shop/AskF6d164fcEval.java',
      holds: [
        '// String text = Ask.INSTANCE.ask(',
        '// return Ask.INSTANCE.ask(',
      ],
    },
    {
      // Its class has another name than its file, and is not the first one.
      file: 'src/main/kotlin/shop/chat-service.kt',
      code: 'package shop\n\ndata class Answer(val text: String)\n\nclass Assistant { fun ask(prompt: String) = prompt }\n',
      line: 5,
      project: { 'build.gradle.kts': '' },
      test: 'src/test/java/shop/ChatService034d0824Test.java',
      eval: 'src/test/java/shop/ChatService034d0824Eval.java',
      holds: [
        '// String text = new Assistant().ask(',
        '// return new Assistant().ask(',
      ],
    },
    {
      // A function in no class, beside a class of another name.
      file: 'src/main/kotlin/shop/tools.kt',
      code: 'package shop\n\nclass Client\n\nfun ask(prompt: String) = prompt\n',
      project: { 'build.gradle.kts': '' },
      test: 'src/test/java/shop/ToolsEc2f87a9Test.java',
      eval: 'src/test/java/shop/ToolsEc2f87a9Eval.java',
      holds: ['// String text = ToolsKt.ask(', '// return ToolsKt.ask('],
    },
    {
      // A function with the name of its file is still in no class.
      file: 'src/main/kotlin/shop/ask.kt',
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: { 'build.gradle.kts': '' },
      test: 'src/test/java/shop/Ask3fde8b2bTest.java',
      eval: 'src/test/java/shop/Ask3fde8b2bEval.java',
      holds: ['// String text = AskKt.ask(', '// return AskKt.ask('],
    },
    {
      // start.spring.io writes this pom. Maven then looks in no other folder.
      file: 'src/main/kotlin/shop/Ask.kt',
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: {
        'pom.xml': testsIn('${project.basedir}/src/test/kotlin'),
      },
      test: 'src/test/kotlin/shop/AskF6d164fcTest.java',
      eval: 'src/test/kotlin/shop/AskF6d164fcEval.java',
      holds: [
        '- run: mvn -B test',
        '"evals/src--main--kotlin--shop--Ask-a8438bfb.json"',
      ],
    },
    {
      // A module takes the folder from the pom above it, and can have its own.
      file: 'shop/core/src/main/kotlin/shop/Ask.kt',
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: {
        'pom.xml': testsIn('src/test/java'),
        'shop/pom.xml': testsIn('src/test/kotlin/'),
        'shop/core/pom.xml':
          '<!-- <testSourceDirectory>a</testSourceDirectory> -->',
        'web/pom.xml': testsIn('tests'),
      },
      test: 'shop/core/src/test/kotlin/shop/AskF6d164fcTest.java',
      eval: 'shop/core/src/test/kotlin/shop/AskF6d164fcEval.java',
      holds: [
        '-pl shop/core -am',
        'new File("../../evals/shop--core--src--main--kotlin--shop--Ask-f9137e39.json")',
      ],
    },
    {
      file: 'src/main/kotlin/shop/Ask.kt',
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: { 'pom.xml': testsIn('${tests.folder}') },
      test: 'src/main/kotlin/shop/Ask.kt:1',
      eval: 'src/main/kotlin/shop/Ask.kt:1',
      holds: ['testSourceDirectory', 'same answer', '- run: mvn -B test'],
    },
    {
      // Only its build knows where the tests of such a project are.
      file: 'shared/src/commonMain/kotlin/shop/Ask.kt',
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: { 'settings.gradle.kts': '' },
      test: 'shared/src/commonMain/kotlin/shop/Ask.kt:1',
      eval: 'shared/src/commonMain/kotlin/shop/Ask.kt:1',
      holds: ['not in src/main', 'same answer', '- run: ./gradlew test'],
    },
    {
      // Kotlin puts the same sign before the digit.
      file: 'src/main/kotlin/shop/2fa.kt',
      code: 'package shop\n\nfun ask(prompt: String) = prompt\n',
      project: { 'build.gradle.kts': '' },
      test: 'src/test/java/shop/_2fa7bc75ba8Test.java',
      eval: 'src/test/java/shop/_2fa7bc75ba8Eval.java',
      holds: ['class _2fa7bc75ba8Test {', '// String text = _2faKt.ask('],
    },
  ],
};
