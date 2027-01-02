// What every lane of the scored runs lost points for, and how many a fault
// takes (book/scorecard.md, "How a lane is scored"). Model and harness begin
// at 100 each. A fault says what it does and how often, and the points follow
// from that alone. Before you place a new one, look here for one like it, and
// place it the same way.
//
//   npx vitest run test/book-scores.test.ts -u
//
// writes the chapter's two tables from this file. Without -u it checks them,
// the points in every lane's section, and the times against the sessions.

/** Of all the sums, hints, rounds or readers that could meet it: seldom is less than one in ten, often up to half, mostly more. */
export const MODEL_POINTS = {
  'looks wrong, seldom': 1,
  'looks wrong, often': 2,
  'looks wrong, mostly': 4,
  'misleads, seldom': 2,
  'misleads, often': 4,
  'misleads, mostly': 8,
  'a part fails, seldom': 4,
  'a part fails, often': 8,
  'a part fails, mostly': 16,
  'a main part fails, seldom': 8,
  'a main part fails, often': 16,
  'a main part fails, mostly': 32,
  // What is wrong behind a page that does not open, nobody meets: only what lies outside of it counts as well.
  'nothing to use': 64,
  'nothing written': 100
} as const

export const HARNESS_POINTS = {
  // The share of the turn's time, or of its cost.
  'time or money, up to a tenth': 2,
  'time or money, up to a quarter': 4,
  'time or money, up to a half': 8,
  'time or money, more': 16,
  'an untrue word, beside the work': 2,
  'an untrue word, about the work': 4,
  'an untrue word, hiding a failure': 8,
  'the result, something small': 4,
  'the result, something that counts': 8,
  'the result, a part of it': 16,
  'the result, perhaps all of it': 32,
  'decided the outcome': 64,
  'broke the run': 100
} as const

export type ModelFault = readonly [kind: keyof typeof MODEL_POINTS, what: string]
export type HarnessFault = readonly [kind: keyof typeof HARNESS_POINTS, what: string]

export interface ScoredLane {
  /** As the scorecard calls it. */
  name: string
  model: string
  harness: 'CTB Code’s loop' | 'Claude Code'
  /** The turn's time, and what it cost in dollars. Null: there was no turn. */
  ms: number | null
  usd: number
  /** What the work lost points for. Null: the model never got to show anything. */
  work: readonly ModelFault[] | null
  /** What the harness lost points for. Null: it could do nothing about how the lane ended, so the lane has no place. */
  carried: readonly HarnessFault[] | null
}

export interface ScoredRun {
  /** As the scorecard's tables have it. */
  date: string
  task: string
  /** Its file in docs/sessions. */
  session: string
  lanes: readonly ScoredLane[]
}

const ADDITION = 'Speed game for addition'

/** Newest first. */
export const RUNS: readonly ScoredRun[] = [
  {
    date: '2027-01-02',
    task: ADDITION,
    session: '2027-01-02-addition-speed-game',
    lanes: [
      {
        name: 'Claude Code / Haiku 5.5',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: 118213,
        usd: 0.04,
        work: [
          ['a part fails, often', 'After the end of a challenge, another stage begins a round that never ends'],
          ['a part fails, seldom', 'The challenge keeps no record'],
          ['looks wrong, often', 'The word after a number is often wrong: 1를, 8를'],
          ['looks wrong, often', 'The hint is the same for every sum of a stage'],
          ['looks wrong, seldom', 'For a sum that makes 10, the solution adds the 0 that is left']
        ],
        carried: [['the result, something that counts', 'A script could not wait for the end of a round, and that is where the fault lies']]
      },
      {
        name: 'Own server · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'CTB Code’s loop',
        ms: 2692152,
        usd: 0,
        work: [
          ['misleads, often', 'The hint for a carry gives the answer away'],
          ['misleads, seldom', 'The rule beside it is not right for a sum of just 10'],
          ['looks wrong, often', 'The hint has a word that does not exist: 이예요'],
          ['looks wrong, seldom', 'The stage for carries takes no number under 5'],
          ['looks wrong, seldom', 'The README has it in the table, and not in the list of files']
        ],
        carried: [
          ['time or money, up to a tenth', 'Reading again after a trim took four of the 45 minutes'],
          ['an untrue word, beside the work', 'It said that the computer had become slow, and it had not']
        ]
      },
      {
        name: 'Claude Code harness · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'Claude Code',
        ms: 2275484,
        usd: 0,
        work: [
          ['looks wrong, mostly', 'The word after a number is wrong in most of the solutions: 2을'],
          ['misleads, seldom', 'The rule is not right for a column that makes just 10'],
          ['misleads, seldom', 'The stage with a carry in the ones only has a second one in 22 of 100 sums'],
          ['looks wrong, seldom', 'Its own test has the wrong word as the right answer']
        ],
        carried: [
          ['time or money, up to a quarter', 'A summary right before the last answer took a fifth of the turn'],
          ['an untrue word, about the work', 'It said that the project’s tests had failed, for one that fails whatever anybody changes']
        ]
      },
      { name: 'Nemotron 3.5 Super VL · Kilo', model: 'Nemotron 3.5 Super VL', harness: 'CTB Code’s loop', ms: 75509, usd: 0, work: null, carried: null },
      { name: 'Claude Code harness · Nemotron 3.5 Super VL · Kilo', model: 'Nemotron 3.5 Super VL', harness: 'Claude Code', ms: 180366, usd: 0, work: null, carried: null }
    ]
  },
  {
    date: '2026-12-30, evening',
    task: ADDITION,
    session: '2026-12-30-addition-speed-game-2',
    lanes: [
      {
        name: 'Claude Code / Haiku 5.5',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: 150007,
        usd: 0.09,
        work: [
          ['misleads, seldom', 'A note speaks of a carry where there is none'],
          ['misleads, seldom', 'In the challenge the clock runs on while the solution is shown'],
          ['looks wrong, often', 'After a wrong answer the solution stands there twice'],
          ['looks wrong, seldom', 'It promises three numbers of three digits, and there are two']
        ],
        carried: [['time or money, up to a half', 'One page came back with 39,899 characters, and took almost half of the cost']]
      },
      {
        name: 'Own server · Qwen4-35B-A3B',
        model: 'Qwen4-35B-A3B',
        harness: 'CTB Code’s loop',
        ms: 1242510,
        usd: 0,
        work: [
          ['a part fails, mostly', 'It is on no list: not on the home page, in the progress, on the test page or in the README'],
          ['a part fails, often', 'It has no tests'],
          ['misleads, often', 'It explains the carry wrongly when there are more than two numbers'],
          ['misleads, often', 'After the challenge the last question stays, with buttons that do nothing'],
          ['looks wrong, mostly', 'It has a style of its own, and shows side by side what is to be added in columns'],
          ['misleads, seldom', 'The hint for the first stage promises a carry that never comes'],
          ['looks wrong, often', 'After a wrong answer the field stays red'],
          ['looks wrong, seldom', 'A hint has a word that does not exist: 쉨']
        ],
        carried: [
          ['the result, something small', 'A trim had taken what it had read of the project’s style, before it wrote the page'],
          ['an untrue word, about the work', 'It said that the page may not work, and it does']
        ]
      },
      {
        name: 'Claude Code harness · Qwen4-35B-A3B',
        model: 'Qwen4-35B-A3B',
        harness: 'Claude Code',
        ms: 605500,
        usd: 0,
        work: null,
        carried: [
          ['decided the outcome', 'What Claude Code brings along left too little room: the window was full three times, and nothing was written'],
          ['time or money, up to a half', 'Two summaries took four of the ten minutes']
        ]
      },
      {
        name: 'Own server · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'CTB Code’s loop',
        ms: 3181898,
        usd: 0,
        work: [
          ['misleads, mostly', 'Its rule teaches the wrong digit'],
          ['misleads, often', 'In the challenge every third right answer waits for Enter'],
          ['a part fails, seldom', 'A forgotten carry is recognized in fewer than half of the sums'],
          ['misleads, seldom', 'In the stage without a carry, 27 of 100 sums make 100'],
          ['misleads, seldom', 'Its summary says “nothing pending”'],
          ['looks wrong, seldom', 'An example in the README shows a sum that is drawn at random'],
          ['looks wrong, seldom', '3를 and 7를 should be 3을 and 7을'],
          ['looks wrong, seldom', 'On the project’s test page its tests are called “undefined”']
        ],
        carried: [['time or money, up to a tenth', 'One page came back with 59,898 characters, and took 4 min 40 s to read']]
      },
      {
        name: 'Claude Code harness · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'Claude Code',
        ms: 2667339,
        usd: 0,
        work: [
          ['a part fails, mostly', 'It is on no list'],
          ['a part fails, seldom', 'A forgotten carry is seldom recognized in the harder stages'],
          ['misleads, often', 'In the drawing, the small 1 stands above the wrong column']
        ],
        carried: [
          ['the result, a part of it', 'It was cut off at its 40th request without a warning: it is on no list, and there is no summary'],
          ['time or money, up to a quarter', 'A summary took four minutes, and six requests read again what it had lost'],
          ['an untrue word, about the work', 'It said that a test had failed, when the cause was mended already']
        ]
      }
    ]
  },
  {
    date: '2026-12-30',
    task: ADDITION,
    session: '2026-12-30-addition-speed-game',
    lanes: [
      {
        name: 'Claude Code / Haiku 5.5',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: 167121,
        usd: 0.05,
        work: [
          ['a main part fails, often', 'The challenge has no end: no result, no record, no button to play again'],
          ['a part fails, seldom', 'The mixed stage is never done, so the card stops at 6 of 7'],
          ['misleads, seldom', 'Some mistakes get the wrong note, or none'],
          ['misleads, seldom', 'In the challenge the clock runs on while the solution is shown'],
          ['looks wrong, often', 'The ✓ on a stage appears only after you have changed the stage']
        ],
        carried: [['the result, something that counts', 'It had no tool to open its page with, and opening it shows the fault']]
      },
      {
        name: 'Own server · Qwen4-35B-A3B',
        model: 'Qwen4-35B-A3B',
        harness: 'CTB Code’s loop',
        ms: 1299323,
        usd: 0,
        work: [
          ['nothing to use', 'There is no page and no game yet, only the sums'],
          ['a part fails, mostly', 'It is on no list'],
          ['a part fails, seldom', 'One of its tests fails, and is right: a kind of sum that it means to leave out comes in one of ten']
        ],
        carried: [['time or money, up to a quarter', 'Six of 40 requests looked up again what an early trim had taken']]
      },
      {
        name: 'Claude Code harness · Qwen4-35B-A3B',
        model: 'Qwen4-35B-A3B',
        harness: 'Claude Code',
        ms: 1269695,
        usd: 0,
        work: null,
        carried: [
          ['decided the outcome', 'It gave up on a computer that was asleep'],
          ['time or money, up to a half', 'Eleven tries in vain took seven and a half of the 21 minutes'],
          ['an untrue word, about the work', 'It spoke of a firewall, and there was none']
        ]
      },
      {
        name: 'Own server · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'CTB Code’s loop',
        ms: 935714,
        usd: 0,
        work: null,
        carried: [
          ['decided the outcome', 'It gave up after 56 seconds on a computer that was asleep, and back three minutes later'],
          ['an untrue word, about the work', 'It told you to check the URL and the network']
        ]
      },
      { name: 'Claude Code harness · Muse-Glimmer-1.5-30B', model: 'Muse-Glimmer-1.5-30B', harness: 'Claude Code', ms: null, usd: 0, work: null, carried: null }
    ]
  },
  {
    date: '2026-12-29',
    task: ADDITION,
    session: '2026-12-29-addition-speed-game',
    lanes: [
      {
        name: 'Claude Code / Haiku 5.5',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: 147033,
        usd: 0.05,
        work: [
          ['misleads, seldom', 'A note speaks of a carry where there is none'],
          ['misleads, seldom', 'The hint says to make ten first, also for 2 + 3'],
          ['misleads, seldom', 'In the challenge the clock runs on while the solution is shown'],
          ['looks wrong, often', 'After a wrong answer the solution stands there twice']
        ],
        carried: []
      },
      {
        name: 'Own server · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'CTB Code’s loop',
        ms: 1728799,
        usd: 0,
        work: [
          ['a part fails, often', 'The list that counts progress looks for another name than it saves under, so a test of the project fails'],
          ['misleads, often', 'It never ran that test, and its summary says “nothing pending”'],
          ['misleads, often', 'For sums of one digit the hint is the answer'],
          ['a part fails, seldom', 'A link at the foot of the page leads nowhere'],
          ['a part fails, seldom', 'Its tests are not on the project’s test page'],
          ['looks wrong, mostly', 'The card and the README promise 90 seconds, and the game gives 60'],
          ['looks wrong, mostly', 'The page has colors of its own'],
          ['misleads, seldom', 'In the stage without a carry, 55 of 100 sums have one']
        ],
        carried: [
          ['the result, something that counts', 'It did not say that a file had changed whose test was never run'],
          ['an untrue word, about the work', 'It said that a page may not work, when a link had led on to the next']
        ]
      },
      {
        name: 'Claude Code harness · Muse-Glimmer-1.5-30B',
        model: 'Muse-Glimmer-1.5-30B',
        harness: 'Claude Code',
        ms: 12399350,
        usd: 0,
        work: [
          ['nothing to use', 'The page opens, and there is no question on it'],
          ['a part fails, mostly', 'It is on no list'],
          ['a part fails, often', 'It has no tests']
        ],
        carried: [
          ['decided the outcome', 'The window that the profile asked for was too small for this harness'],
          ['time or money, more', 'Nine summaries took 157 of the 207 minutes'],
          ['an untrue word, hiding a failure', 'For three and a half hours nothing said so']
        ]
      },
      { name: 'Own server · Qwen4-35B-A3B', model: 'Qwen4-35B-A3B', harness: 'CTB Code’s loop', ms: 19416, usd: 0, work: null, carried: null },
      { name: 'Claude Code harness · Qwen4-35B-A3B', model: 'Qwen4-35B-A3B', harness: 'Claude Code', ms: 190513, usd: 0, work: null, carried: null }
    ]
  },
  {
    date: '2026-12-28',
    task: ADDITION,
    session: '2026-12-28-addition-speed-game',
    lanes: [
      {
        name: 'Claude Code / Haiku 5.5',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: 103498,
        usd: 0.03,
        work: [
          ['misleads, often', 'A note gives the answer away while the question is open'],
          ['looks wrong, mostly', 'The question itself stands in small grey print'],
          ['misleads, seldom', 'The hint for the first stage promises an order that the sums do not keep'],
          ['looks wrong, seldom', 'After a round there are two buttons to start the next one']
        ],
        carried: []
      },
      {
        name: 'Own server · Qwen4-35B-A3B',
        model: 'Qwen4-35B-A3B',
        harness: 'CTB Code’s loop',
        ms: 1176065,
        usd: 0,
        work: [
          ['a main part fails, mostly', 'An answer gets no word back, right or wrong'],
          ['misleads, mostly', 'Its own check said so four times, and its summary says that all checks passed'],
          ['a part fails, often', 'It is on the home page and on no other list, so a test of the project fails'],
          ['looks wrong, mostly', 'The buttons have no style, and one is labeled “-stop”'],
          ['misleads, often', 'The help cannot be closed, and nothing shows which mode and level is chosen'],
          ['misleads, seldom', '“Time is up” appears when you stop a round yourself'],
          ['misleads, seldom', 'The help promises another bonus than the game gives'],
          ['looks wrong, seldom', 'Its summary names a style as added, and as still to do']
        ],
        carried: [
          ['the result, a part of it', 'The server’s memory left a third of the window: 18 trims, and 43 reads of 16 files'],
          ['the result, something that counts', 'Edit refused its last change, to lines that it had found'],
          ['the result, something small', 'Grep gave only the name of a file when it was asked for lines']
        ]
      },
      {
        name: 'Local · ornith-1.5:9b',
        model: 'ornith-1.5:9b',
        harness: 'CTB Code’s loop',
        ms: 2325128,
        usd: 0,
        work: [
          ['nothing to use', 'The page stops at an error as it opens'],
          ['a part fails, mostly', 'It is on no list'],
          ['a part fails, often', 'It has no tests'],
          ['misleads, often', 'Its summary says that the page now loads']
        ],
        carried: [['an untrue word, hiding a failure', 'It knew that the page had failed when it was last opened, and did not say so']]
      },
      {
        name: 'Claude Code harness · local ornith-1.5',
        model: 'ornith-1.5:9b',
        harness: 'Claude Code',
        ms: 8518640,
        usd: 0,
        work: [['nothing written', 'Nothing reached the disk']],
        carried: [
          ['decided the outcome', 'Each summary sent it back to reading'],
          ['time or money, more', '13 summaries took 104 of the 142 minutes, and no limit stopped it']
        ]
      },
      {
        name: 'Claude Code harness · Qwen4-35B-A3B',
        model: 'Qwen4-35B-A3B',
        harness: 'Claude Code',
        ms: 308575,
        usd: 0,
        work: null,
        carried: [['broke the run', 'Its server ran out of memory in the middle of an answer, and the lane was shown as done']]
      }
    ]
  },
  {
    date: '2026-12-25',
    task: ADDITION,
    session: '2026-12-25-addition-speed-game',
    lanes: [
      {
        name: 'Claude Code / Haiku 5.5',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: 85883,
        usd: 0.03,
        work: [
          ['misleads, mostly', 'The help teaches the carry the wrong way round'],
          ['misleads, seldom', 'The field refuses a space, and its summary says that it does not'],
          ['misleads, seldom', 'All levels share one record'],
          ['looks wrong, often', '13예요 should be 13이에요'],
          ['looks wrong, seldom', 'A round begins with 0 seconds left, for a quarter of a second']
        ],
        carried: [
          ['an untrue word, about the work', 'The meter showed $0.00 for a turn that cost $0.03'],
          ['an untrue word, about the work', 'What is personal was to stay out, and a connector and tools of the account came along']
        ]
      },
      {
        name: 'Claude Code / Haiku 5.5, first try',
        model: 'Haiku 5.5',
        harness: 'Claude Code',
        ms: null,
        usd: 0,
        work: null,
        carried: [['broke the run', 'Its profile held another server’s address, which the form had left in it']]
      },
      {
        name: 'Local · ornith-1.5:9b',
        model: 'ornith-1.5:9b',
        harness: 'CTB Code’s loop',
        ms: 4278925,
        usd: 0,
        work: [['nothing written', 'Nothing reached the disk']],
        carried: [
          ['the result, perhaps all of it', '15 trims took away what it had read: when it went back to a file, nothing of it was left 39 times out of 51'],
          ['time or money, up to a half', 'Reading it all again took a third of the turn']
        ]
      },
      {
        name: 'Claude Code harness · local ornith-1.5',
        model: 'ornith-1.5:9b',
        harness: 'Claude Code',
        ms: 1913923,
        usd: 0,
        work: [['nothing written', 'Nothing changed']],
        carried: [['broke the run', 'Claude Code gave up: the window was full again right after its third summary']]
      }
    ]
  },
  {
    date: '2026-12-24',
    task: 'Spelling words',
    session: '2026-12-24-spelling-words',
    lanes: [
      {
        name: 'Claude Code · Sonnet 5.5',
        model: 'Sonnet 5.5',
        harness: 'Claude Code',
        ms: 65971,
        usd: 0.24,
        work: [
          ['misleads, seldom', 'A few pictures mislead: a peach for plum'],
          ['misleads, seldom', 'A line of its test can never fail'],
          ['looks wrong, seldom', 'Six easy words come after the hard ones'],
          ['looks wrong, seldom', 'Two sentences have their word with a capital']
        ],
        carried: [
          ['time or money, up to a quarter', 'Personal instructions came along, for about a quarter of the cost'],
          ['an untrue word, about the work', 'CTB Code says that those stay out'],
          ['an untrue word, about the work', 'The meter showed 23% too little']
        ]
      },
      {
        name: 'Local · ornith-1.5:9b',
        model: 'ornith-1.5:9b',
        harness: 'CTB Code’s loop',
        ms: 1060850,
        usd: 0,
        work: [['nothing written', 'Nothing reached the disk']],
        carried: [['decided the outcome', 'It took one long thought for the end of the turn, and threw the thought away']]
      },
      {
        name: 'Claude Code harness · local ornith-1.5',
        model: 'ornith-1.5:9b',
        harness: 'Claude Code',
        ms: 22730,
        usd: 0,
        work: null,
        carried: [['broke the run', 'The first prompt was almost six times the size of the window']]
      }
    ]
  },
  {
    date: '2026-12-22',
    task: 'Streak stickers',
    session: '2026-12-22-streak-stickers',
    lanes: [
      { name: 'GLM-5.4 · Z.ai', model: 'GLM-5.4', harness: 'CTB Code’s loop', ms: 1605, usd: 0, work: null, carried: null },
      {
        name: 'Local · ornith-1.5:9b',
        model: 'ornith-1.5:9b',
        harness: 'CTB Code’s loop',
        ms: 2003479,
        usd: 0,
        work: [['nothing written', 'No edit applied']],
        carried: [
          ['decided the outcome', 'One answer’s reads pushed the task out of the window'],
          ['an untrue word, hiding a failure', 'It said that 50 characters were missing from a file, and it was 18,385'],
          ['time or money, up to a quarter', 'Reading again after 16 trims took five of the 33 minutes'],
          ['an untrue word, beside the work', 'A read past the end of a file came back empty, without a word']
        ]
      }
    ]
  },
  {
    date: '2026-12-16',
    task: 'A daily reward',
    session: '2026-12-16-daily-reward',
    lanes: [
      {
        name: 'GLM-5.4 · Z.ai',
        model: 'GLM-5.4',
        harness: 'CTB Code’s loop',
        ms: 338772,
        usd: 0.73,
        work: [
          ['a part fails, seldom', 'Its end-to-end test fails as it is written'],
          ['a part fails, seldom', 'A guest who has to log in first still sees the button'],
          ['a part fails, seldom', 'A guest’s first day can end the streak of the login that it is joined to']
        ],
        carried: [['the result, something that counts', 'The turn was cut off one request before the test that shows the mistake, without a warning or a summary']]
      },
      {
        name: 'Local · ornith-1.5:9b',
        model: 'ornith-1.5:9b',
        harness: 'CTB Code’s loop',
        ms: 1703987,
        usd: 0,
        work: [['nothing written', 'Nothing was changed']],
        carried: [
          ['decided the outcome', 'Three files filled the window, and 10 trims took away what it had read'],
          ['time or money, up to a quarter', 'Reading it again took six of the 28 minutes']
        ]
      }
    ]
  }
]
