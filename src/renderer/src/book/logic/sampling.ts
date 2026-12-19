// How a sampler turns a model's next-token scores into a draw (the book's
// chapter The next token). The scores are log-probabilities over the whole
// vocabulary, as Ollama returns them, for the likeliest few tokens.

export interface Candidate {
  token: string
  logprob: number
}

export interface Settings {
  /** 0 picks the likeliest token every time (greedy). */
  temperature: number
  /** Keep only the k likeliest. */
  topK: number
  /** Then keep the fewest whose shares, after temperature, reach p. */
  topP: number
}

export interface Shaped {
  token: string
  /** Its share of the whole vocabulary, as the model scored it. */
  base: number
  /** Its chance of being drawn with these settings (0 when cut). */
  chance: number
  /** Why it cannot be drawn, if it cannot. */
  cut: null | 'top_k' | 'top_p' | 'greedy'
}

/**
 * The chance of each candidate under `settings`: top_k cuts by rank,
 * temperature reshapes what is left, top_p keeps the fewest whose shares add
 * up to p, and the survivors share the draw. With `topK` no larger than the
 * candidates given, nothing outside them could be drawn, so this is exact.
 */
export function shape(candidates: readonly Candidate[], settings: Settings): Shaped[] {
  const sorted = [...candidates].sort((a, b) => b.logprob - a.logprob)
  const out: Shaped[] = sorted.map((c) => ({ token: c.token, base: Math.exp(c.logprob), chance: 0, cut: null }))
  if (out.length === 0) return out
  if (settings.temperature <= 0) {
    out.forEach((c, i) => {
      c.chance = i === 0 ? 1 : 0
      c.cut = i === 0 ? null : 'greedy'
    })
    return out
  }
  const k = Math.max(1, Math.min(Math.round(settings.topK), out.length))
  out.forEach((c, i) => {
    if (i >= k) c.cut = 'top_k'
  })
  // exp(l / T) is proportional to exp(z / T): the log-probabilities differ
  // from the raw scores by one constant, which normalizing removes.
  const top = sorted[0]!.logprob
  const weights = sorted.slice(0, k).map((c) => Math.exp((c.logprob - top) / settings.temperature))
  const total = weights.reduce((a, b) => a + b, 0)
  const tempered = weights.map((w) => w / total)
  let keep = 0
  let sum = 0
  while (keep < k) {
    sum += tempered[keep]!
    keep++
    if (sum >= settings.topP - 1e-9) break
  }
  const kept = tempered.slice(0, keep).reduce((a, b) => a + b, 0)
  for (let i = 0; i < k; i++) {
    if (i < keep) out[i]!.chance = tempered[i]! / kept
    else out[i]!.cut = 'top_p'
  }
  return out
}

/** One draw from the shaped chances; `random` returns a number in [0, 1). */
export function draw(shaped: readonly Shaped[], random: () => number = Math.random): number {
  let r = random()
  for (let i = 0; i < shaped.length; i++) {
    r -= shaped[i]!.chance
    if (r < 0) return i
  }
  return Math.max(0, shaped.findLastIndex((s) => s.chance > 0))
}
