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

test("the five seeded books have ten valid, book-specific multiple-choice questions", async () => {
  const books = JSON.parse(await readFile(new URL("../public/quiz-books.json", import.meta.url), "utf8"));
  const seededNames = ["Genesis", "Exodus", "Psalms", "Matthew", "John"];
  const seededBooks = books.filter((book) => seededNames.includes(book.bookName));

  assert.equal(seededBooks.length, seededNames.length);
  for (const book of seededBooks) {
    assert.equal(book.questions.length, 10, `${book.bookName} should have ten questions`);
    for (const question of book.questions) {
      assert.equal(question.options.length, 4);
      assert.ok(question.correctAnswerIndex >= 0 && question.correctAnswerIndex < 4);
      assert.ok(question.explanation.length > 0);
      const referenceBook = book.bookName === "Psalms" ? "Psalm" : book.bookName;
      assert.ok(question.verseReference.startsWith(`${referenceBook} `));
    }
  }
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

test("quiz catalog is included in the offline app shell cache", async () => {
  const worker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.ok(worker.includes('"./quiz-books.json"'));
});
