// The edits that ornith-1.5:9b got wrong on the streak-stickers task: both of
// its edits in the second scored run, and those of the two tries by hand
// after it (docs/10-scorecard.md). Each named a text the file does not have
// word for word. With each, the part of the file it was meant for, from
// kids-world at d1c37af.

export interface FilePart {
  file: string
  /** The number of its first line in the file. */
  firstLine: number
  text: string
}

export const PARTS = {
  stickers: {
    file: 'public/js/shared/stickers.js',
    firstLine: 165,
    text: [
      "  { key: 'bull-run', icon: '🐂', name: 'Bull Run', text: 'Make 1,000 coins of profit selling shares', test: (s) => s.stockgain >= 1000, goal: 1000, of: 'stockgain' },",
      "  { key: 'stock-tycoon', icon: '🏦', name: 'Stock Tycoon', text: 'Make 25,000 coins of profit selling shares', test: (s) => s.stockgain >= 25000, goal: 25000, of: 'stockgain' },",
      "  { key: 'skip-to-it', icon: '🪢', name: 'Skip to It', text: 'Jump over a jump rope 10 times in a row', test: (s) => s.ropebest >= 10, goal: 10, of: 'ropebest' },",
      "  { key: 'rope-champ', icon: '🏅', name: 'Rope Champ', text: 'Jump over a jump rope 100 times in a row', test: (s) => s.ropebest >= 100, goal: 100, of: 'ropebest' },"
    ].join('\n')
  },
  keys: {
    file: 'public/js/shared/stickers.js',
    firstLine: 195,
    text: "export const STAT_KEYS = ['placed', 'picked', 'painted', 'hills', 'stamps', 'planted', 'sprouts', 'fruit', 'shells', 'stars', 'gems', 'diamonds', 'petted', 'fed', 'invited', 'perched', 'adopted', 'tricks', 'petpals', 'spouts', 'slides', 'rides', 'searides', 'drives', 'drilled', 'railed', 'lifts', 'escalators', 'walkways', 'stockbuys', 'stockwins', 'stockgain', 'stocksheld', 'stockworld', 'wishes', 'slices', 'presents', 'balloons', 'bounces', 'ropejumps', 'ropebest', 'campouts', 'toasted', 'freed', 'helped', 'kings', 'queens', 'beasts', 'towers', 'defended', 'said', 'danced', 'visits', 'guests', 'swims', 'highest', 'nights', 'rainbows', 'steps', 'popped', 'loot', 'crits', 'furnished', 'volcanohouses', 'sat', 'along', 'flights', 'teas', 'arcade', 'blobpops', 'pairsfound', 'hideseek', 'hidden', 'seekfound', 'capsules', 'capsuletoys', 'monsterfigs', 'monstertoys', 'chests', 'keys', 'parts', 'forged', 'souls', 'fused', 'soulmax', 'trades', 'notes', 'tunes', 'channels', 'strokes', 'gogames', 'gowins', 'gomokugames', 'gomokuwins', 'quizzes', 'quizright', 'quizperfect', 'dishes', 'cookright', 'studies', 'studyright', 'byheart', 'photos', 'sown', 'harvested', 'watered', 'pearls', 'islands', 'laps', 'races', 'racewins', 'escapes', 'tornadoes', 'coasters', 'typed', 'typewpm', 'rainbest', 'robotruns', 'fished', 'fishcm', 'earned', ...TOLD_KEYS, ...MONSTER_LOG.flatMap((k) => [seenKey(k), popKey(k)]), ...FISH_KINDS.map((c) => caughtKey(c.key))];"
  },
  daily: {
    file: 'test/daily.test.js',
    firstLine: 13,
    text: [
      'const noon = (y, m, d) => new Date(y, m - 1, d, 12).getTime();',
      `const on = (y, m, d) => ({ day: \`\${y}-\${String(m).padStart(2, '0')}-\${String(d).padStart(2, '0')}\`, run: 1 });`,
      'const dailyOf = (run, y = 2026, m = 12, d = 16) => ({ ...on(y, m, d), run });'
    ].join('\n')
  }
} satisfies Record<string, FilePart>

export interface Miss {
  /** Where it happened, and at which request. */
  by: 'the run' | 'try 1' | 'try 2'
  n: number
  part: keyof typeof PARTS
  /** What the model gave as old_string. */
  wanted: string
  /** What it gave as new_string, where only the spaces around `wanted` are wrong: these edits go in now. */
  changed?: string
}

export const MISSES: readonly Miss[] = [
  {
    by: 'the run',
    n: 24,
    part: 'keys',
    wanted: "  'drilled', 'railed', 'lifts', 'escalators', 'walkways', 'stockbuys',",
    changed: "  'drilled', 'railed', 'lifts', 'escalators', 'walkways', 'stockbuys', 'dailies', 'dailybest',"
  },
  {
    by: 'the run',
    n: 40,
    part: 'keys',
    wanted: "  'drilled', 'railed', 'lifts', 'escalators', 'walkways', 'stockbuys',",
    changed: "  'drilled', 'railed', 'lifts', 'escalators', 'walkways', 'stockbuys', 'dailies', 'dailybest',"
  },
  {
    by: 'try 1',
    n: 7,
    part: 'stickers',
    wanted: "  { key: 'ropejumps', icon: '🪢', name: 'Rope Champ', text: 'Jump over a jump rope 10 times in a row', test: (s) => s.ropebest >= 10, goal: 10, of: 'ropebest' },"
  },
  {
    by: 'try 1',
    n: 7,
    part: 'keys',
    wanted: "  ... 'bounces', 'ropejumps', 'ropebest', 'campouts',"
  },
  {
    by: 'try 1',
    n: 9,
    part: 'keys',
    wanted: "  ... 'bounces', 'ropejumps', 'ropebest', 'campouts',"
  },
  {
    by: 'try 2',
    n: 13,
    part: 'keys',
    wanted: "  'ropejumps', 'ropebest',",
    changed: "  'ropejumps', 'ropebest', 'dailies', 'dailybest',"
  },
  {
    by: 'try 2',
    n: 16,
    part: 'keys',
    wanted: "  'ropejumps', 'ropebest', 'campouts',",
    changed: "  'ropejumps', 'ropebest', 'dailies', 'dailybest', 'campouts',"
  },
  {
    by: 'try 2',
    n: 26,
    part: 'daily',
    wanted: [
      `const on = (y, m, d) => ({ day: \`\${y}-\${String(m).padStart(2,'0')}-\${String(d).padStart(2,'0')}\`, run: 1 });`,
      'const dailyOf = (run, y = 2026, m = 12, d = 16) => ({ ...on(y, m, d), run });'
    ].join('\n')
  }
]
