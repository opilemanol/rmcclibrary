"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BarChart3, BookOpen, Check, ChevronLeft, ChevronRight, CircleCheck, CircleX, Lightbulb, Search, Share2, Timer, Trophy, UserRound, Volume2, VolumeX, X } from "lucide-react";
import { getDatabase } from "@/lib/offline-storage";
import { formatQuizDuration, getHintOptionIndexes, prepareQuizSession, scoreQuiz } from "@/lib/quiz-logic";
import { getQuizAttempts, getQuizBooks, getQuizProgress, saveQuizAttempt } from "@/lib/quiz-repository";
import { requestQuizInterstitial, requestRewardedHint, shareImage } from "@/lib/native-share";
import type { BookProgress, QuizAttempt, QuizBook } from "@/lib/quiz-types";

type Props = {
  onExit: () => void;
  onNotice: (message: string) => void;
};

type QuizMode = "books" | "quiz" | "result" | "stats";

export default function QuizSection({ onExit, onNotice }: Props) {
  const [books, setBooks] = useState<QuizBook[]>([]);
  const [progress, setProgress] = useState<BookProgress[]>([]);
  const [attempts, setAttempts] = useState<QuizAttempt[]>([]);
  const [playerName, setPlayerName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<QuizMode>("books");
  const [search, setSearch] = useState("");
  const [sessionSize, setSessionSize] = useState<number | "all">(10);
  const [selectedBook, setSelectedBook] = useState<QuizBook | null>(null);
  const [sessionQuestions, setSessionQuestions] = useState<QuizBook["questions"]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<{ answers: Record<number, number>; score: ReturnType<typeof scoreQuiz>; durationSeconds: number } | null>(null);
  const [pendingBook, setPendingBook] = useState<QuizBook | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [showNameDialog, setShowNameDialog] = useState(false);
  const [saving, setSaving] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [hintOptions, setHintOptions] = useState<Record<number, number[]>>({});
  const [requestingHint, setRequestingHint] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const startedAt = useRef<number | null>(null);
  const audioContext = useRef<AudioContext | null>(null);

  const refresh = async () => {
    const [loadedBooks, loadedProgress, loadedAttempts, savedName] = await Promise.all([
      getQuizBooks(),
      getQuizProgress(),
      getQuizAttempts(),
      getDatabase().user_settings.get("quizPlayerName"),
    ]);
    setBooks(loadedBooks);
    setProgress(loadedProgress);
    setAttempts(loadedAttempts);
    setPlayerName(savedName?.settingValue ?? "");
  };

  useEffect(() => {
    let active = true;
    refresh()
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Quiz content could not be loaded.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const quizStartedAt = startedAt.current;
    if (mode !== "quiz" || quizStartedAt === null) return;
    const updateElapsed = () => setElapsedSeconds(Math.floor((Date.now() - quizStartedAt) / 1000));
    updateElapsed();
    const interval = window.setInterval(updateElapsed, 1000);
    return () => window.clearInterval(interval);
  }, [mode, questionIndex]);

  useEffect(() => () => {
    if (audioContext.current && audioContext.current.state !== "closed") {
      void audioContext.current.close();
    }
  }, []);

  const visibleBooks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return books.filter((book) => !query || book.bookName.toLocaleLowerCase().includes(query));
  }, [books, search]);

  const progressByBook = useMemo(() => new Map(progress.map((entry) => [entry.bookName, entry])), [progress]);
  const completedBooks = progress.filter((entry) => entry.attempts > 0).length;
  const averageScore = attempts.length
    ? Math.round(attempts.reduce((sum, attempt) => sum + attempt.percentage, 0) / attempts.length)
    : 0;
  const currentQuestion = sessionQuestions[questionIndex];

  const beginQuiz = (book: QuizBook) => {
    const questions = prepareQuizSession(book.questions, sessionSize);
    setSelectedBook(book);
    setSessionQuestions(questions);
    setAnswers({});
    setResult(null);
    setQuestionIndex(0);
    setHintOptions({});
    setElapsedSeconds(0);
    startedAt.current = Date.now();
    setMode("quiz");
  };

  const playTone = (frequency: number) => {
    if (!soundEnabled) return;
    try {
      const context = audioContext.current ?? new AudioContext();
      audioContext.current = context;
      if (context.state === "suspended") void context.resume();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.08, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.16);
    } catch {
      onNotice("Sound playback is unavailable in this browser.");
      setSoundEnabled(false);
    }
  };

  const unlockHint = async () => {
    if (!currentQuestion || hintOptions[questionIndex] || requestingHint) return;
    if (!window.AndroidShare) {
      onNotice("Rewarded hints are available in the RMCC Android app.");
      return;
    }
    setRequestingHint(true);
    try {
      const rewarded = await requestRewardedHint();
      if (!rewarded) {
        onNotice("A rewarded ad was unavailable. Please try again later.");
        return;
      }
      const hiddenOptions = getHintOptionIndexes(currentQuestion);
      setHintOptions((current) => ({ ...current, [questionIndex]: hiddenOptions }));
      if (hiddenOptions.includes(answers[questionIndex])) {
        setAnswers((current) => {
          const next = { ...current };
          delete next[questionIndex];
          return next;
        });
      }
    } finally {
      setRequestingHint(false);
    }
  };

  const chooseBook = (book: QuizBook) => {
    if (book.questions.length === 0) {
      onNotice(`Questions for ${book.bookName} are coming soon.`);
      return;
    }
    if (!playerName.trim()) {
      setPendingBook(book);
      setNameDraft("");
      setShowNameDialog(true);
      return;
    }
    beginQuiz(book);
  };

  const savePlayerName = async () => {
    const name = nameDraft.trim();
    if (!name) {
      onNotice("Enter a player name to continue.");
      return;
    }
    try {
      await getDatabase().user_settings.put({
        id: "quizPlayerName",
        settingName: "quizPlayerName",
        settingValue: name,
      });
      setPlayerName(name);
      setShowNameDialog(false);
      if (pendingBook) beginQuiz(pendingBook);
      setPendingBook(null);
    } catch {
      onNotice("Could not save your player name on this device.");
    }
  };

  const submitQuiz = async () => {
    if (!selectedBook || saving || answers[questionIndex] === undefined || startedAt.current === null) return;
    const score = scoreQuiz(sessionQuestions, answers);
    const durationSeconds = Math.floor((Date.now() - startedAt.current) / 1000);
    const attempt: QuizAttempt = {
      id: crypto.randomUUID(),
      bookName: selectedBook.bookName,
      score: score.score,
      totalQuestions: score.totalQuestions,
      percentage: score.percentage,
      date: new Date().toISOString(),
      durationSeconds,
    };
    setSaving(true);
    try {
      await saveQuizAttempt(attempt);
      await requestQuizInterstitial();
      setResult({ answers: { ...answers }, score, durationSeconds });
      playTone(score.score === score.totalQuestions ? 660 : 330);
      const previousProgress = progressByBook.get(attempt.bookName);
      setProgress((current) => {
        const nextProgress: BookProgress = {
          bookName: attempt.bookName,
          bestScore: Math.max(previousProgress?.bestScore ?? 0, attempt.percentage),
          attempts: (previousProgress?.attempts ?? 0) + 1,
          lastAttemptDate: attempt.date,
        };
        return current.some((entry) => entry.bookName === attempt.bookName)
          ? current.map((entry) => entry.bookName === attempt.bookName ? nextProgress : entry)
          : [...current, nextProgress];
      });
      setAttempts((current) => [...current, attempt]);
      setMode("result");
    } catch {
      onNotice("Your quiz result could not be saved. Check device storage and try again.");
    } finally {
      setSaving(false);
    }
  };

  const shareScore = async () => {
    if (!selectedBook || !result) return;
    const text = `${playerName || "A RMCC quiz player"} scored ${result.score.score}/${result.score.totalQuestions} (${result.score.percentage}%) on the ${selectedBook.bookName} Bible Quiz in ${formatQuizDuration(result.durationSeconds)}!\n\nChallenge Me on RMCC App on this Bible Quiz.`;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 630;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Image canvas is unavailable.");
      const background = context.createLinearGradient(0, 0, canvas.width, canvas.height);
      background.addColorStop(0, "#f5f7fb");
      background.addColorStop(1, "#e8efff");
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#ffffff";
      context.beginPath();
      context.roundRect(44, 44, 1112, 542, 34);
      context.fill();

      const logo = new Image();
      logo.src = "/store_icon.png";
      await new Promise<void>((resolve, reject) => {
        logo.onload = () => resolve();
        logo.onerror = () => reject(new Error("RMCC logo could not be loaded."));
      });
      context.drawImage(logo, 82, 82, 100, 100);
      context.fillStyle = "#172033";
      context.font = "700 36px Arial";
      context.fillText("RMCC CHURCH LIBRARY", 204, 132);
      context.fillStyle = "#647084";
      context.font = "24px Arial";
      context.fillText("BIBLE QUIZ CHALLENGE", 204, 172);
      context.fillStyle = "#172033";
      context.font = "700 49px Arial";
      context.fillText(playerName || "Quiz Player", 82, 280);
      context.font = "700 42px Arial";
      context.fillText(selectedBook.bookName, 82, 350);
      context.fillStyle = "#244fc5";
      context.font = "700 66px Arial";
      context.fillText(`${result.score.score}/${result.score.totalQuestions}  ·  ${result.score.percentage}%`, 82, 442);
      context.fillStyle = "#647084";
      context.font = "26px Arial";
      context.fillText("Challenge Me on RMCC App on this Bible Quiz", 82, 520);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Quiz image could not be created.")), "image/png");
      });
      const file = new File([blob], `rmcc-${selectedBook.bookName.toLocaleLowerCase().replaceAll(" ", "-")}-quiz.png`, { type: "image/png" });
      const imageAndTextShared = await shareImage(blob, file.name, "RMCC Bible Quiz", text);
      if (!imageAndTextShared) onNotice("This browser cannot attach images to a share. The score text was shared separately and the image was saved.");
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      onNotice(cause instanceof Error ? cause.message : "Could not share your quiz score.");
    }
  };

  const renderBooks = (testament: "Old" | "New") => {
    const testamentBooks = visibleBooks.filter((book) => book.testament === testament);
    return <section className="quiz-testament" key={testament}>
      <div className="section-heading"><div><p className="eyebrow">{testament === "Old" ? "39 BOOKS" : "27 BOOKS"}</p><h2>{testament} Testament</h2></div></div>
      {testamentBooks.length === 0
        ? <p className="muted quiz-no-books">No books match your search.</p>
        : <div className="quiz-book-grid">{testamentBooks.map((book) => {
          const bookProgress = progressByBook.get(book.bookName);
          return <button className="quiz-book-card" key={book.bookName} onClick={() => chooseBook(book)}>
            <span className="quiz-book-icon"><BookOpen size={22} /></span>
            <span className={`quiz-testament-badge ${testament === "New" ? "new" : ""}`}>{testament} Testament</span>
            <strong>{book.bookName}</strong>
            <small>{book.category}{book.questions.length === 0 ? " · Coming soon" : ""}</small>
            <span className="quiz-book-progress">
              <span>{bookProgress?.attempts ? `${bookProgress.attempts} attempt${bookProgress.attempts === 1 ? "" : "s"}` : "Not attempted"}</span>
              <b>{bookProgress?.attempts ? `Best ${bookProgress.bestScore}%` : "—"}</b>
            </span>
            {bookProgress?.attempts ? <span className="quiz-mini-progress"><i style={{ width: `${bookProgress.bestScore}%` }} /></span> : null}
          </button>;
        })}</div>}
    </section>;
  };

  if (loading) return <div className="page quiz-page"><div className="empty-state" role="status"><BookOpen size={30} /><h3>Loading Bible quiz...</h3></div></div>;
  if (error) return <div className="page quiz-page"><div className="empty-state" role="alert"><CircleX size={30} /><h3>Quiz content is unavailable</h3><p>{error}</p><button className="button button-secondary" onClick={() => { setError(""); setLoading(true); refresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Quiz content could not be loaded.")).finally(() => setLoading(false)); }}>Try again</button></div></div>;

  return <div className="page quiz-page">
    {mode === "books" && <>
      <div className="page-heading quiz-heading">
        <div><button className="back-button" onClick={onExit}><ArrowLeft size={17} /> Library home</button><p className="eyebrow">LEARN AND GROW</p><h1>Bible Quiz</h1><p className="muted">Explore all 66 books of the Bible, one question at a time.</p></div>
        <button className="icon-button quiz-stats-button" aria-label="View quiz statistics" onClick={() => setMode("stats")}><BarChart3 size={21} /><span>Stats</span></button>
      </div>
      <div className="quiz-player-row"><div><UserRound size={17} /><span>{playerName ? `Player: ${playerName}` : "Set your player name"}</span></div><button className="plain-button" onClick={() => { setNameDraft(playerName); setPendingBook(null); setShowNameDialog(true); }}>{playerName ? "Edit name" : "Add name"}</button></div>
      <div className="search-field quiz-search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search Bible books..." aria-label="Search Bible books" /><button aria-label="Clear book search" onClick={() => setSearch("")}><X size={15} /></button></div>
      <label className="quiz-session-size">Questions per attempt
        <select aria-label="Questions per attempt" value={sessionSize} onChange={(event) => setSessionSize(event.target.value === "all" ? "all" : Number(event.target.value))}>
          {[10, 25, 50, 100, 250, 500, 1000].map((size) => <option value={size} key={size}>{size} questions</option>)}
          <option value="all">All available</option>
        </select>
      </label>
      {renderBooks("Old")}
      {renderBooks("New")}
      {showNameDialog && <div className="quiz-dialog-backdrop" role="presentation"><section className="quiz-name-dialog" role="dialog" aria-modal="true" aria-labelledby="quiz-name-title"><button className="icon-button quiz-dialog-close" aria-label="Close" onClick={() => { setShowNameDialog(false); setPendingBook(null); }}><X size={18} /></button><span className="quiz-dialog-icon"><UserRound size={23} /></span><h2 id="quiz-name-title">What should we call you?</h2><p>Your name will appear on your quiz score share. It stays on this device.</p><label htmlFor="quiz-player-name">Player name</label><input id="quiz-player-name" autoFocus maxLength={40} value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void savePlayerName(); }} placeholder="Enter your name" /><div className="form-actions"><button className="button" onClick={() => void savePlayerName()}>Save and continue</button><button className="button button-secondary" onClick={() => { setShowNameDialog(false); setPendingBook(null); }}>Cancel</button></div></section></div>}
    </>}

    {mode === "stats" && <>
      <div className="page-heading"><button className="back-button" onClick={() => setMode("books")}><ArrowLeft size={17} /> Back to books</button><p className="eyebrow">YOUR PROGRESS</p><h1>Quiz statistics</h1><p className="muted">Your quiz history is saved privately on this device.</p></div>
      <div className="quiz-stats-grid">
        <article><span className="quiz-stat-icon"><Trophy size={20} /></span><strong>{attempts.length}</strong><small>Quizzes taken</small></article>
        <article><span className="quiz-stat-icon"><BarChart3 size={20} /></span><strong>{averageScore}%</strong><small>Average score</small></article>
        <article><span className="quiz-stat-icon"><BookOpen size={20} /></span><strong>{completedBooks}/66</strong><small>Books completed</small></article>
      </div>
      <section className="quiz-stat-progress"><div><strong>Book completion</strong><b>{completedBooks} of 66 books</b></div><span className="quiz-progress-track"><i style={{ width: `${completedBooks / 66 * 100}%` }} /></span></section>
      {attempts.length === 0
        ? <div className="empty-state"><Trophy size={30} /><h3>Your quiz journey starts here</h3><p>Complete a book quiz to see your scores and progress.</p></div>
        : <><h2 className="subheading">Recent attempts</h2><div className="content-list">{[...attempts].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10).map((attempt) => <div className="quiz-attempt-row" key={attempt.id}><span className="quiz-book-icon"><BookOpen size={18} /></span><span><strong>{attempt.bookName}</strong><small>{new Date(attempt.date).toLocaleDateString()}{attempt.durationSeconds !== undefined ? ` · ${formatQuizDuration(attempt.durationSeconds)}` : ""}</small></span><b>{attempt.score}/{attempt.totalQuestions} · {attempt.percentage}%</b></div>)}</div></>}
    </>}

    {mode === "quiz" && selectedBook && currentQuestion && <>
      <div className="quiz-flow-heading"><button className="back-button" onClick={() => setMode("books")}><ArrowLeft size={17} /> Books</button><span>{selectedBook.bookName}</span><div className="quiz-controls"><span className="quiz-timer" aria-live="off"><Timer size={16} /> {formatQuizDuration(elapsedSeconds)}</span><button className="quiz-sound-button" aria-label={soundEnabled ? "Turn quiz sounds off" : "Turn quiz sounds on"} aria-pressed={soundEnabled} onClick={() => setSoundEnabled((enabled) => !enabled)}>{soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}<span>Sound</span></button></div></div>
      <article className="quiz-question-card" key={`${selectedBook.bookName}-${questionIndex}`}>
        <div className="quiz-counter-row"><span>Question {questionIndex + 1} of {sessionQuestions.length}</span><b>{Math.round((questionIndex + 1) / sessionQuestions.length * 100)}%</b></div>
        <span className="quiz-progress-track"><i style={{ width: `${(questionIndex + 1) / sessionQuestions.length * 100}%` }} /></span>
        <p className="eyebrow">{selectedBook.testament} TESTAMENT · {selectedBook.category}</p>
        <h1>{currentQuestion.questionText}</h1>
        <div className="quiz-hint-row">
          <button className="button button-secondary quiz-hint-button" disabled={requestingHint || Boolean(hintOptions[questionIndex])} onClick={() => void unlockHint()}><Lightbulb size={17} />{requestingHint ? "Loading rewarded ad..." : hintOptions[questionIndex] ? "Hint unlocked" : "Watch ad for a hint"}</button>
          {hintOptions[questionIndex] && <span role="status">Two incorrect options have been removed.</span>}
        </div>
        <div className="quiz-options" role="radiogroup" aria-label="Answer options">
          {currentQuestion.options.map((option, index) => {
            const removedByHint = hintOptions[questionIndex]?.includes(index) ?? false;
            return <button key={`${currentQuestion.id}-${index}`} role="radio" aria-checked={answers[questionIndex] === index} disabled={removedByHint} className={`quiz-option ${answers[questionIndex] === index ? "selected" : ""} ${removedByHint ? "hint-removed" : ""}`} onClick={() => { setAnswers({ ...answers, [questionIndex]: index }); playTone(480); }}><span>{String.fromCharCode(65 + index)}</span>{option}{answers[questionIndex] === index && <Check size={18} />}</button>;
          })}
        </div>
        <div className="quiz-pager">
          <button className="button button-secondary" disabled={questionIndex === 0} onClick={() => setQuestionIndex(questionIndex - 1)}><ChevronLeft size={17} /> Previous</button>
          {questionIndex === sessionQuestions.length - 1
            ? <button className="button" disabled={answers[questionIndex] === undefined || saving} onClick={() => void submitQuiz()}>{saving ? "Saving..." : "Submit Quiz"} <Check size={17} /></button>
            : <button className="button" disabled={answers[questionIndex] === undefined} onClick={() => setQuestionIndex(questionIndex + 1)}>Next <ChevronRight size={17} /></button>}
        </div>
      </article>
    </>}

    {mode === "result" && selectedBook && result && <>
      <div className="page-heading"><p className="eyebrow">QUIZ COMPLETE</p><h1>Your {selectedBook.bookName} score</h1><p className="muted">Well done, {playerName || "quiz player"}! Review your answers below.</p></div>
      <section className="quiz-result-summary"><span className="quiz-result-trophy"><Trophy size={28} /></span><strong>{result.score.score}/{result.score.totalQuestions}</strong><b>{result.score.percentage}%</b><span>{result.score.score} correct · {result.score.totalQuestions - result.score.score} incorrect</span><span className="quiz-result-time"><Timer size={15} /> Completed in {formatQuizDuration(result.durationSeconds)}</span></section>
      <div className="form-actions quiz-result-actions"><button className="button" onClick={() => void shareScore()}><Share2 size={17} /> Share score</button><button className="button button-secondary" onClick={() => beginQuiz(selectedBook)}>Retake quiz</button><button className="button button-secondary" onClick={() => setMode("books")}>Back to books</button></div>
      <h2 className="subheading">Answer review</h2>
      <div className="quiz-review-list">{sessionQuestions.map((question, index) => {
        const correct = result.answers[index] === question.correctAnswerIndex;
        return <article className={`quiz-review-card ${correct ? "correct" : "incorrect"}`} key={question.id}><div className="quiz-review-heading">{correct ? <CircleCheck size={19} /> : <CircleX size={19} />}<strong>{index + 1}. {question.questionText}</strong></div><p><b>Your answer:</b> {result.answers[index] === undefined ? "Not answered" : question.options[result.answers[index]]}</p><p><b>Correct answer:</b> {question.options[question.correctAnswerIndex]}</p><p>{question.explanation}</p><small>{question.verseReference}</small></article>;
      })}</div>
    </>}
  </div>;
}
