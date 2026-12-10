"use client";

import { getDatabase } from "./offline-storage";
import { BIBLE_BOOK_ORDER, type BookProgress, type QuizAttempt, type QuizBook } from "./quiz-types";

const bookOrder = new Map<string, number>(BIBLE_BOOK_ORDER.map((name, index): [string, number] => [name, index]));

function sortBooks(books: QuizBook[]): QuizBook[] {
  return books.sort((first, second) =>
    (bookOrder.get(first.bookName) ?? Number.MAX_SAFE_INTEGER)
    - (bookOrder.get(second.bookName) ?? Number.MAX_SAFE_INTEGER));
}

function isValidBook(value: unknown): value is QuizBook {
  if (!value || typeof value !== "object") return false;
  const book = value as QuizBook;
  return typeof book.bookName === "string"
    && (book.testament === "Old" || book.testament === "New")
    && typeof book.category === "string"
    && Array.isArray(book.questions)
    && book.questions.every((question) =>
      typeof question.id === "string"
      && typeof question.questionText === "string"
      && Array.isArray(question.options)
      && question.options.length === 4
      && Number.isInteger(question.correctAnswerIndex)
      && question.correctAnswerIndex >= 0
      && question.correctAnswerIndex < 4
      && typeof question.explanation === "string"
      && typeof question.verseReference === "string");
}

export async function getQuizBooks(): Promise<QuizBook[]> {
  const db = getDatabase();
  const storedBooks = await db.quiz_books.toArray();
  const cachedGenesis = storedBooks.find((book) => book.bookName === "Genesis");
  if (storedBooks.length === 66 && cachedGenesis?.questions.length === 1000) return sortBooks(storedBooks);

  const response = await fetch("/quiz-books.json");
  if (!response.ok) throw new Error(`Quiz books could not be loaded (HTTP ${response.status}).`);
  const catalog: unknown = await response.json();
  if (!Array.isArray(catalog) || catalog.length !== 66 || !catalog.every(isValidBook)
    || new Set(catalog.map((book) => book.bookName)).size !== 66
    || catalog.find((book) => book.bookName === "Genesis")?.questions.length !== 1000
    || !BIBLE_BOOK_ORDER.every((bookName) => catalog.some((book) => book.bookName === bookName))) {
    throw new Error("The bundled quiz catalog is incomplete or invalid.");
  }
  await db.quiz_books.bulkPut(catalog);
  return sortBooks(catalog);
}

export async function getQuizProgress(): Promise<BookProgress[]> {
  return getDatabase().book_progress.toArray();
}

export async function getQuizAttempts(): Promise<QuizAttempt[]> {
  return getDatabase().quiz_attempts.toArray();
}

export async function saveQuizAttempt(attempt: QuizAttempt): Promise<void> {
  const db = getDatabase();
  await db.transaction("rw", [db.quiz_attempts, db.book_progress], async () => {
    const previous = await db.book_progress.get(attempt.bookName);
    await db.quiz_attempts.put(attempt);
    await db.book_progress.put({
      bookName: attempt.bookName,
      bestScore: Math.max(previous?.bestScore ?? 0, attempt.percentage),
      attempts: (previous?.attempts ?? 0) + 1,
      lastAttemptDate: attempt.date,
    });
  });
}
