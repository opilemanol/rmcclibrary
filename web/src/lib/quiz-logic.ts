import type { QuizQuestion } from "./quiz-types";

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

export function prepareQuizSession(
  questions: QuizQuestion[],
  questionLimit: number | "all",
  random: () => number = Math.random,
): QuizQuestion[] {
  const requestedCount = questionLimit === "all"
    ? questions.length
    : Math.min(questions.length, Math.max(0, Math.floor(questionLimit)));

  return shuffle(questions, random)
    .slice(0, requestedCount)
    .map((question) => {
      const choices = shuffle(
        question.options.map((text, originalIndex) => ({ text, originalIndex })),
        random,
      );
      return {
        ...question,
        options: [choices[0].text, choices[1].text, choices[2].text, choices[3].text],
        correctAnswerIndex: choices.findIndex((choice) => choice.originalIndex === question.correctAnswerIndex),
      };
    });
}

export function scoreQuiz(questions: QuizQuestion[], answers: Record<number, number>): {
  score: number;
  totalQuestions: number;
  percentage: number;
} {
  const score = questions.reduce(
    (total, question, index) => total + (answers[index] === question.correctAnswerIndex ? 1 : 0),
    0,
  );
  const totalQuestions = questions.length;
  return {
    score,
    totalQuestions,
    percentage: totalQuestions ? Math.round((score / totalQuestions) * 100) : 0,
  };
}

export function getHintOptionIndexes(question: QuizQuestion): number[] {
  return question.options
    .map((_, index) => index)
    .filter((index) => index !== question.correctAnswerIndex)
    .slice(0, 2);
}

export function formatQuizDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  const paddedMinutes = String(minutes).padStart(2, "0");
  const paddedSeconds = String(seconds).padStart(2, "0");
  return hours
    ? `${hours}:${paddedMinutes}:${paddedSeconds}`
    : `${paddedMinutes}:${paddedSeconds}`;
}
