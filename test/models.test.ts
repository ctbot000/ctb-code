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

  it('adds the parts up over a turn', () => {
    expect(addUsage(hour, { ...emptyUsage(), cacheWriteTokens: 10 })).toMatchObject({ cacheWriteTokens: 1_500_010, cacheWrite1hTokens: 1_000_000 })
    expect(addUsage(emptyUsage(), emptyUsage())).toEqual(emptyUsage())
  })
})
