import { Ollama } from 'ollama'
import type { ModelProfile } from '@shared/types'
import { smallestWindow } from '../engines/claude-code-lane'
import { isLocalServer } from './local-server'
import { modelInfo, toProviderError } from './ollama'
import { ProviderError } from './types'

// The context window of a model that Ollama runs.
//
// Ollama keeps one copy of a model loaded, and that copy has one window. Its
// own API takes the size with every request (num_ctx). The
// Anthropic-compatible one, which Claude Code speaks, has no field for it: the
// model runs with Ollama's default there, and a prompt that is too long for it
// is cut without a word, your task first. Two things follow.
//
// - For Claude Code, the size has to be part of the model. So its lane runs on
//   a copy that has it written in. Such a copy is a name and a few settings.
//   It shares the weights, and so it takes no room on the disk, and none in
//   memory: Ollama uses the loaded model for both names, as long as they ask
//   for the same window.
// - Lanes that use the same model must agree on that window. If they do not,
//   Ollama loads the model anew every time they take turns, and reads the
//   whole conversation from its start.

/** Where the copies are kept, out of the way of your own models. */
const COPIES = 'ctb-code/'

/** Whether a model in Ollama's list is one of these copies. */
export const isWindowedCopy = (name: string): boolean => name.startsWith(COPIES)

/** The copy's name: ornith-1.5:9b with 65,536 tokens is ctb-code/ornith-1.5:9b-64k. */
export function windowedName(model: string, window: number): string {
  const colon = model.lastIndexOf(':')
  const tagged = colon > model.lastIndexOf('/')
  const name = (tagged ? model.slice(0, colon) : model).replace(/[/:]/g, '-')
  const tag = tagged ? model.slice(colon + 1) : 'latest'
  return `${COPIES}${name}:${tag}-${window % 1024 ? window : `${window / 1024}k`}`
}

export interface WindowedModel {
  /** The name to ask the server for. */
  model: string
  contextWindow: number
}

/**
 * A model that has the window written into it, for an API that cannot ask for
 * one. Made anew for every lane that starts, which takes a moment and also
 * picks up a model you have pulled again. Null when the server is not Ollama.
 */
export async function withWindow(options: { host: string; model: string; contextWindow: number; atLeast: number }): Promise<WindowedModel | null> {
  const { host, model, atLeast } = options
  const client = new Ollama({ host })
  try {
    if (typeof (await client.version()).version !== 'string') return null
  } catch (error) {
    // Another server answers this question with an error of its own.
    if (!(error instanceof TypeError)) return null
    throw new ProviderError(`Nothing answers at ${host}.`, 'Start the server there. For Ollama, run `ollama serve` or open the Ollama app.', true)
  }
  try {
    const info = await modelInfo(client, model)
    if (!info.capabilities.includes('tools')) {
      throw new ProviderError(`${model} does not support tool calling, and Claude Code can do nothing without it.`, 'Pick a model with the "tools" capability, such as ornith-1.5.')
    }
    const contextWindow = Math.min(options.contextWindow, info.maxContext ?? Infinity)
    if (contextWindow < atLeast) {
      throw new ProviderError(
        `${model} has a window of ${contextWindow.toLocaleString('en-US')} tokens at most, and Claude Code needs ${atLeast.toLocaleString('en-US')} with this output limit.`,
        'Pick a model with a larger window, or run this one in CTB Code’s own loop, which needs less.'
      )
    }
    if (info.numCtx === contextWindow) return { model, contextWindow }
    const copy = windowedName(model, contextWindow)
    await client.create({ model: copy, from: model, parameters: { num_ctx: contextWindow } })
    return { model: copy, contextWindow }
  } catch (error) {
    throw error instanceof ProviderError ? error : toProviderError(error, host, model)
  }
}

/** The window a lane asks for: its profile's, and with Claude Code on a server of your own no less than it can work in. */
export function wantedWindow(profile: ModelProfile): number {
  const claudeCode = profile.engine === 'claude-agent-sdk' && isLocalServer(profile.baseUrl)
  return claudeCode ? Math.max(profile.contextWindow, smallestWindow(profile.maxOutputTokens)) : profile.contextWindow
}

/** The largest window that a lane or any of its session's other lanes on the same model asks for. */
export function sharedWindow(profile: ModelProfile, session: ModelProfile[], ollamaUrl: string): number {
  return Math.max(...[profile, ...session.filter((other) => sameModel(profile, other, ollamaUrl))].map(wantedWindow))
}

/** Whether two lanes run on one loaded model: the same one, on the same server of your own. */
export function sameModel(a: ModelProfile, b: ModelProfile, ollamaUrl: string): boolean {
  const key = loadedModel(a, ollamaUrl)
  return key !== null && key === loadedModel(b, ollamaUrl)
}

/** The server and the model a lane runs on, when that is an Ollama of your own; null when it is not. */
export function loadedModel(profile: ModelProfile, ollamaUrl: string): string | null {
  // Only these lanes can choose a window: one asks for it, the other gets a copy.
  const claudeCode = profile.engine === 'claude-agent-sdk' && isLocalServer(profile.baseUrl)
  if (profile.provider !== 'ollama' && !claudeCode) return null
  const url = profile.baseUrl || ollamaUrl
  const address = url.includes('://') ? url : `http://${url}`
  if (!URL.canParse(address)) return null
  const { hostname, port, protocol } = new URL(address)
  const host = /^(127\..*|\[::1\])$/.test(hostname) ? 'localhost' : hostname
  return `${host}:${port || (protocol === 'https:' ? 443 : 80)} ${profile.model.includes(':') ? profile.model : `${profile.model}:latest`}`
}
