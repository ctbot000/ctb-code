import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { addUsage, costOf, DEFAULT_PROFILES, emptyUsage } from '@shared/models'
import type { SessionSnapshot, Usage } from '@shared/types'

// Prices: what CTB Code makes of the token counts.

const pricingOf = (id: string) => DEFAULT_PROFILES.find((p) => p.id === id)!.pricing!

describe('costOf', () => {
  it('comes to what Claude Code itself counted for the Sonnet lane of the third scored run', () => {
    const { session } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-24-spelling-words.json'), 'utf8')) as { session: SessionSnapshot }
    const lane = session.lanes.find((l) => l.profile.id === 'claude-code-sonnet')!
    const result = lane.trace.find((entry) => entry.title.startsWith('Result:'))!.data as { modelUsage: Record<string, Record<string, number>> }
    const counted = result.modelUsage['claude-sonnet-5-5']!
    // The profile has moved on to Sonnet 5.6, at the same prices.
    // Claude Code asks for a cache that lasts an hour, for all of it.
    expect(counted['cacheCreationEphemeral1hInputTokens']).toBe(lane.meters.totals.cacheWriteTokens)
    const usage: Usage = { ...lane.meters.totals, cacheWrite1hTokens: counted['cacheCreationEphemeral1hInputTokens'] }
    expect(costOf(pricingOf('claude-code-sonnet'), usage)).toBeCloseTo(counted['costUSD']!, 9)
    // At the price of a five-minute cache, as before, the lane looked cheaper than it was.
    expect(lane.meters.costUsd).toBeCloseTo(0.18627, 5)
  })

  const hour: Usage = { ...emptyUsage(), cacheWriteTokens: 1_500_000, cacheWrite1hTokens: 1_000_000 }

  it('bills each part of the cache writes at its own price', () => {
    expect(costOf(pricingOf('claude-code-opus'), hour)).toBeCloseTo(8 + 2.5, 9)
  })

  it('takes twice the input price for an hour where a saved profile has none', () => {
    expect(costOf({ input: 4, output: 20, cacheWrite: 5 }, hour)).toBeCloseTo(8 + 2.5, 9)
    // A provider with no price for writes at all bills them as input.
    expect(costOf({ input: 1, output: 4 }, hour)).toBeCloseTo(1.5, 9)
  })

  it('takes the higher prices of a model that has them for a long prompt, cached or not', () => {
    const haiku = pricingOf('claude-api-haiku')
    const at = (cached: number): Usage => ({ ...emptyUsage(), inputTokens: 1000, cacheReadTokens: cached, outputTokens: 1000 })
    expect(costOf(haiku, at(99_000))).toBeCloseTo((1000 * 0.1 + 99_000 * 0.01 + 1000 * 0.5) / 1e6, 12)
    expect(costOf(haiku, at(99_001))).toBeCloseTo((5 * (1000 * 0.1 + 99_001 * 0.01 + 1000 * 0.5)) / 1e6, 12)
    // Two requests of 60,000 tokens are two short prompts, not one long one.
    const request = at(59_000)
    expect(2 * costOf(haiku, request)).toBeLessThan(costOf(haiku, addUsage(request, request)) / 4)
  })

  it('takes another rise for the answer to a long prompt, where a model has one', () => {
    const gemini = { input: 2, output: 12, cacheRead: 0.2, longPrompt: { over: 200_000, times: 2, timesOutput: 1.5 } }
    const at = (inputTokens: number): Usage => ({ ...emptyUsage(), inputTokens, outputTokens: 1000 })
    expect(costOf(gemini, at(200_000))).toBeCloseTo((200_000 * 2 + 1000 * 12) / 1e6, 12)
    expect(costOf(gemini, at(200_001))).toBeCloseTo((200_001 * 4 + 1000 * 18) / 1e6, 12)
  })

  it('takes the host’s word for what an answer cost, if it says', () => {
    const usage: Usage = { ...emptyUsage(), inputTokens: 1_000_000, costUsd: 0.25 }
    expect(costOf({ input: 4, output: 20 }, usage)).toBe(0.25)
    expect(costOf({ input: 4, output: 20 }, { ...usage, costUsd: 0 })).toBe(0)
    // A sum of requests is not one: each was counted already.
    expect(addUsage(usage, usage)).not.toHaveProperty('costUsd')
  })

  it('comes to what the Haiku lane of the fourth scored run cost, where the meter showed $0.00', () => {
    const { session } = JSON.parse(readFileSync(join(__dirname, '../docs/sessions/2026-12-25-addition-speed-game.json'), 'utf8')) as { session: SessionSnapshot }
    const lane = session.lanes.find((l) => l.profile.model === 'claude-haiku-5-5' && l.meters.requests > 0)!
    const { modelUsage } = lane.trace.find((entry) => entry.title.startsWith('Result:'))!.data as { modelUsage: Record<string, Record<string, number>> }
    const counted = modelUsage['claude-haiku-5-5']!
    expect(lane.meters.costUsd).toBe(0)
    // Its largest prompt had 66,858 tokens, so all 15 requests were at the lower prices.
    expect(Math.max(...lane.items.flatMap((item) => (item.kind === 'step' ? [item.promptTokens ?? 0] : [])))).toBe(66_858)
    const pricing = { ...pricingOf('claude-api-haiku'), longPrompt: undefined }
    const seen = costOf(pricing, lane.meters.totals)
    // Claude Code also sent a request of its own, which the lane does not see.
    const own: Usage = { ...emptyUsage(), inputTokens: counted['inputTokens']! - lane.meters.totals.inputTokens, outputTokens: counted['outputTokens']! - lane.meters.totals.outputTokens }
    expect(seen).toBeCloseTo(0.0288, 4)
    expect(seen + costOf(pricing, own)).toBeCloseTo(counted['costUSD']!, 9)
  })

  it('adds the parts up over a turn', () => {
    expect(addUsage(hour, { ...emptyUsage(), cacheWriteTokens: 10 })).toMatchObject({ cacheWriteTokens: 1_500_010, cacheWrite1hTokens: 1_000_000 })
    expect(addUsage(emptyUsage(), emptyUsage())).toEqual(emptyUsage())
  })
})
