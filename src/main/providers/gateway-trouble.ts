import { z } from 'zod'
import { hostAt, isGateway } from '@shared/hosts'
import type { ModelProfile } from '@shared/types'

// Whether a model can answer now, in the word of OpenRouter and Kilo. They run
// no model themselves, and say of each server behind one how it is doing. In the
// ninth scored run two of five lanes were lost to a free model whose only server
// had been in trouble for half a day, and to ask would have told. That needs no
// key, and no model writes anything for it.

/** 0 for a server that is well, and less for one that is not. */
const Said = z.object({ data: z.object({ endpoints: z.array(z.object({ status: z.number() })) }) })

/** How long an answer may take, and how long it is good for, in milliseconds. */
const PATIENCE = 3000
const KEPT = 60_000
const kept = new Map<string, { at: number; trouble: Promise<boolean> }>()

/** The ids of those among the profiles whose model has no server left that is well. What nobody says anything about counts as well. */
export async function inTrouble(profiles: ModelProfile[]): Promise<string[]> {
  const troubles = await Promise.all(profiles.map((profile) => isGateway(profile.baseUrl) && ask(`${hostAt(profile.baseUrl!)!.openaiUrl}/models/${profile.model}/endpoints`)))
  return profiles.filter((_, i) => troubles[i]).map(({ id }) => id)
}

function ask(url: string): Promise<boolean> {
  const known = kept.get(url)
  if (known && Date.now() - known.at < KEPT) return known.trouble
  const trouble = fetch(url, { signal: AbortSignal.timeout(PATIENCE) })
    .then(async (res) => {
      const { endpoints } = Said.parse(await res.json()).data
      return endpoints.length > 0 && endpoints.every(({ status }) => status < 0)
    })
    .catch(() => false)
  kept.set(url, { at: Date.now(), trouble })
  return trouble
}
