// How the game that Qwen4-35B-A3B wrote on 2026-12-28 takes an answer: the
// functions of its addspeed-game.js that do it, word for word, but for the
// types, the sounds and the clock. The page and its parts are given to it here.
// The figure HiddenMessage runs it.

interface Question {
  a: number
  b: number
  ans: number
}

/** What it uses of its page. */
export interface GamePage {
  prompt: { textContent: string | null }
  input: { value: string; focus(): void }
  result: { textContent: string | null; className: string; hidden: boolean | string }
  score: { textContent: string | null }
  streak: { textContent: string | null }
}

export interface Game {
  answer(): void
  question(): Question
}

/** Starts a round. `keep` leaves out the one call that hides the message, which Qwen's code has. */
export function qwenGame(page: GamePage, { keep = false, rng = Math.random }: { keep?: boolean; rng?: () => number } = {}): Game {
  const { prompt: elPrompt, input: elInput, result: elResult, score: elScore, streak: elStreak } = page;
  const state = { mode: 'practice', running: true, score: 0, streak: 0, bestStreak: 0, attempts: 0, correct: 0, currentQ: null as Question | null };

  // Its own addspeed.js, for the stage of two-digit sums.
  const AS = {
    generate(): Question {
      const a = 10 + Math.floor(rng() * 90);
      const b = 10 + Math.floor(rng() * 90);
      return { a: a, b: b, ans: a + b };
    },
    questionText: (q: Question) => q.a + ' + ' + q.b,
    isCorrect: (q: Question, userAnswer: number) => userAnswer === q.ans,
    answerText: (q: Question) => String(q.ans)
  };

  function showResult(type: string, msg: string) {
    elResult.textContent = msg;
    elResult.className = 'result ' + type;
    elResult.hidden = false;
  }

  function hideResult() {
    elResult.hidden = true;
  }

  function updateStats() {
    elScore.textContent = String(state.score);
    elStreak.textContent = String(state.streak);
  }

  function nextProblem() {
    state.currentQ = AS.generate();
    elPrompt.textContent = AS.questionText(state.currentQ);
    elInput.value = '';
    elInput.focus();
    if (!keep) hideResult();
  }

  function handleAnswer() {
    if (!state.running && state.mode === 'challenge') return;
    if (!state.currentQ) return;

    const userVal = parseInt(elInput.value, 10);
    if (isNaN(userVal)) return;

    state.attempts++;

    if (AS.isCorrect(state.currentQ, userVal)) {
      state.correct++;
      state.streak++;
      if (state.streak > state.bestStreak) state.bestStreak = state.streak;

      const bonus = Math.floor(state.streak / 5);
      state.score += 1 + bonus;

      showResult('correct', '✓ 정답!');
    } else {
      state.streak = 0;
      showResult('wrong', '✗ 오답! 정답: ' + AS.answerText(state.currentQ));
    }

    updateStats();
    nextProblem();
  }

  hideResult();
  updateStats();
  nextProblem();
  return { answer: handleAnswer, question: () => state.currentQ! }
}

/** What Qwen's scripts asked of the page after an answer, and at which of its requests each question was in them. */
export const CHECKS = {
  first: { title: 'Requests 17, 18, 22 and 27', asks: ['seen', 'says', 'score'] },
  last: { title: 'Request 30', asks: ['says', 'score'] }
} as const

export type Ask = (typeof CHECKS)['first']['asks'][number]

/** The answers to them, right after an answer to the game. */
export function look(page: Pick<GamePage, 'result' | 'score'>, given: { right: boolean; scoreBefore: number }): Record<Ask, boolean> {
  const says = page.result.textContent ?? ''
  const score = Number(page.score.textContent)
  return {
    seen: !page.result.hidden,
    says: given.right ? says.includes('✓ 정답') : says.includes('오답'),
    score: given.right ? score > given.scoreBefore : score === given.scoreBefore
  }
}
