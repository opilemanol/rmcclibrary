import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);

async function loadTypeScriptModule(relativePath) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  new Function("exports", "require", "module", compiled)(loaded.exports, require, loaded);
  return loaded.exports;
}

test("quiz catalog contains all 66 canonical books in the correct testament", async () => {
  const books = JSON.parse(await readFile(new URL("../public/quiz-books.json", import.meta.url), "utf8"));
  const { BIBLE_BOOK_ORDER } = await loadTypeScriptModule("../src/lib/quiz-types.ts");
  const oldTestament = books.filter((book) => book.testament === "Old");
  const newTestament = books.filter((book) => book.testament === "New");

  assert.equal(books.length, 66);
  assert.equal(oldTestament.length, 39);
  assert.equal(newTestament.length, 27);
  assert.equal(new Set(books.map((book) => book.bookName)).size, 66);
  assert.equal(oldTestament.at(-1).bookName, "Malachi");
  assert.equal(newTestament[0].bookName, "Matthew");
  assert.equal(newTestament.at(-1).bookName, "Revelation");
  assert.equal(BIBLE_BOOK_ORDER[0], "Genesis");
  assert.equal(BIBLE_BOOK_ORDER[18], "Psalms");
  assert.equal(BIBLE_BOOK_ORDER[39], "Matthew");
  assert.equal(BIBLE_BOOK_ORDER[42], "John");
  assert.deepEqual(new Set(BIBLE_BOOK_ORDER), new Set(books.map((book) => book.bookName)));
});

test("Genesis and Exodus have 1,000 valid questions and the remaining seeded books have ten each", async () => {
  const books = JSON.parse(await readFile(new URL("../public/quiz-books.json", import.meta.url), "utf8"));
  const seededNames = ["Genesis", "Exodus", "Psalms", "Matthew", "John"];
  const seededBooks = books.filter((book) => seededNames.includes(book.bookName));

  assert.equal(seededBooks.length, seededNames.length);
  for (const book of seededBooks) {
    const expectedCount = ["Genesis", "Exodus"].includes(book.bookName) ? 1000 : 10;
    assert.equal(book.questions.length, expectedCount);
    for (const question of book.questions) {
      assert.equal(question.options.length, 4);
      assert.equal(new Set(question.options).size, 4);
      assert.ok(question.correctAnswerIndex >= 0 && question.correctAnswerIndex < 4);
      assert.ok(question.explanation.length > 0);
      const referenceBook = book.bookName === "Psalms" ? "Psalm" : book.bookName;
      assert.ok(question.verseReference.startsWith(`${referenceBook} `));
    }
  }
  const genesis = seededBooks.find((book) => book.bookName === "Genesis");
  assert.equal(new Set(genesis.questions.map((question) => question.id)).size, 1000);
  assert.equal(new Set(genesis.questions.map((question) => question.questionText)).size, 1000);
  assert.equal(new Set(genesis.questions.map((question) => question.verseReference)).size, 1000);
  assert.ok(genesis.questions.slice(10).every((question) => question.explanation.includes("World English Bible (WEB)")));
  const exodus = seededBooks.find((book) => book.bookName === "Exodus");
  assert.equal(new Set(exodus.questions.map((question) => question.id)).size, 1000);
  assert.equal(new Set(exodus.questions.map((question) => question.questionText)).size, 1000);
  assert.equal(new Set(exodus.questions.map((question) => question.verseReference)).size, 1000);
  assert.ok(books.filter((book) => !seededNames.includes(book.bookName)).every((book) => book.questions.length === 0));
});

test("quiz scoring calculates correct answers and rounded percentage", async () => {
  const { scoreQuiz } = await loadTypeScriptModule("../src/lib/quiz-logic.ts");
  const questions = [
    { correctAnswerIndex: 0 },
    { correctAnswerIndex: 2 },
    { correctAnswerIndex: 1 },
    { correctAnswerIndex: 3 },
  ];

  assert.deepEqual(scoreQuiz(questions, { 0: 0, 1: 1, 2: 1, 3: 3 }), {
    score: 3,
    totalQuestions: 4,
    percentage: 75,
  });
  assert.deepEqual(scoreQuiz([], {}), { score: 0, totalQuestions: 0, percentage: 0 });
});

test("quiz sessions choose a random subset and shuffle options without losing correct answers", async () => {
  const { prepareQuizSession } = await loadTypeScriptModule("../src/lib/quiz-logic.ts");
  const questions = [
    { id: "q1", options: ["a", "b", "c", "d"], correctAnswerIndex: 0 },
    { id: "q2", options: ["a", "b", "c", "d"], correctAnswerIndex: 3 },
    { id: "q3", options: ["a", "b", "c", "d"], correctAnswerIndex: 1 },
  ];

  const session = prepareQuizSession(questions, 2, () => 0);
  assert.deepEqual(session.map((question) => question.id), ["q2", "q3"]);
  assert.deepEqual(session.map((question) => question.options), [
    ["b", "c", "d", "a"],
    ["b", "c", "d", "a"],
  ]);
  assert.deepEqual(session.map((question) => question.options[question.correctAnswerIndex]), ["d", "b"]);
  assert.notDeepEqual(
    prepareQuizSession(questions, 2, () => 0).map((question) => question.id),
    prepareQuizSession(questions, 2, () => 0.99).map((question) => question.id),
  );
  assert.equal(prepareQuizSession(questions, 100, () => 0).length, 3);
  assert.equal(prepareQuizSession(questions, "all", () => 0).length, 3);
  assert.deepEqual(questions[0].options, ["a", "b", "c", "d"]);
});

test("rewarded hints remove two incorrect choices and quiz durations are readable", async () => {
  const { formatQuizDuration, getHintOptionIndexes } = await loadTypeScriptModule("../src/lib/quiz-logic.ts");
  const question = { options: ["A", "B", "C", "D"], correctAnswerIndex: 2 };

  assert.deepEqual(getHintOptionIndexes(question), [0, 1]);
  assert.equal(formatQuizDuration(65), "01:05");
  assert.equal(formatQuizDuration(3665), "1:01:05");
  assert.equal(formatQuizDuration(-2), "00:00");
});

test("quiz catalog is included in the offline app shell cache", async () => {
  const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.ok(worker.includes('"./quiz-books.json"'));
  assert.ok(worker.includes('const CACHE_NAME = "rmcc-library-shell-v3";'));
});
