// The rule for carrying that Muse-Glimmer-1.5-30B put on the page of its game
// on 2026-12-30, and what comes out when somebody does what it says (Checking
// an agent's work). test/book-logic.test.ts checks the words against the
// recorded session.

/** The rule in Korean, as it stands on the page, around the one word that is wrong, and what belongs there. */
export const RULE = {
  before: '일의 자리부터 더하고, 10이 넘으면 ',
  digit: { tens: '10의', ones: '일의' },
  after: ' 자리 수만 쓰고 1을 다음 자리에 올림해요.'
} as const
/** The one test that looks at such a sentence, from the lane's js/addspeed.test.js. */
export const HINT_TEST = "check('hint mentions carry', S.hint(carryQ).indexOf('올림') >= 0);"

/** Which digit of a column's sum the rule has you write when there is something to carry. */
export type Digit = keyof typeof RULE.digit

export interface RuleColumn {
  name: 'ones' | 'tens' | 'hundreds'
  a: number
  b: number
  /** Brought along from the column before. */
  carried: 0 | 1
  sum: number
  write: number
}

/** Two numbers added on paper, column by column from the right, by that rule. */
export function byRule(a: number, b: number, digit: Digit): { columns: RuleColumn[]; written: number } {
  const columns: RuleColumn[] = []
  const at = (n: number, place: number) => Math.floor(n / 10 ** place) % 10
  let carried: 0 | 1 = 0
  for (const [place, name] of (['ones', 'tens', 'hundreds'] as const).entries()) {
    if (place && !carried && Math.max(a, b) < 10 ** place) break
    const sum: number = at(a, place) + at(b, place) + carried
    columns.push({ name, a: at(a, place), b: at(b, place), carried, sum, write: sum < 10 || digit === 'ones' ? sum % 10 : 1 })
    carried = sum < 10 ? 0 : 1
  }
  return { columns, written: Number(columns.map(({ write }) => write).reverse().join('')) }
}
