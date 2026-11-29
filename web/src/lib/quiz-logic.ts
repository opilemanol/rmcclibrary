import type { QuizQuestion } from "./quiz-types";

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
