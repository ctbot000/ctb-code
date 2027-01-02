import { BlockList, isIP } from 'node:net'
import { fileName, serverAt, tidyServer } from '@shared/servers'
import type { AppSettings, ModelProfile, ModelServer } from '@shared/types'
import { WritingSpeed, type Timed } from '@shared/writing-speed'
import { Agent, fetch as undiciFetch } from 'undici'

// Servers of your own: Ollama, LM Studio, llama.cpp… on this computer or
// another one in its network, or one that you list in Settings.
//
// They differ from a hosted API in two ways that matter here. They have one
// graphics chip for everyone, so lanes on the same model take turns. And they
// can go silent for a very long time and still be at work: while they read a
// long prompt, and, with Ollama, while the model writes a tool call, which is
// sent only once it is complete. At the 16 tokens a second a 9B model writes
// on a 16 GB Mac, a file of 5,000 tokens is five minutes without a byte.

const privateAddresses = new BlockList()
privateAddresses.addAddress('0.0.0.0')
privateAddresses.addSubnet('127.0.0.0', 8)
privateAddresses.addSubnet('10.0.0.0', 8)
privateAddresses.addSubnet('172.16.0.0', 12)
privateAddresses.addSubnet('192.168.0.0', 16)
privateAddresses.addSubnet('169.254.0.0', 16)
privateAddresses.addSubnet('100.64.0.0', 10) // Tailscale and the like
privateAddresses.addAddress('::1', 'ipv6')
privateAddresses.addSubnet('fc00::', 7, 'ipv6')
privateAddresses.addSubnet('fe80::', 10, 'ipv6')

/** Whether a base URL points at this computer or its own network. */
export function isLocalServer(url: string | undefined): boolean {
  if (!url || !URL.canParse(url)) return false
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  const version = isIP(host)
  if (version) return privateAddresses.check(host, version === 6 ? 'ipv6' : 'ipv4')
  // A name without a dot, or with an ending that is never public.
  return !host.includes('.') || /\.(localhost|local|lan|internal|home\.arpa|ts\.net)$/.test(host)
}

/** What the two questions below need of the settings. */
export type Servers = Pick<AppSettings, 'ollamaUrl' | 'servers'>

/** Whether a base URL is that of a server of your own. */
export function isOwnServer(url: string | undefined, { servers }: Servers): boolean {
  return isLocalServer(url) || serverAt(url, servers) !== undefined
}

/** Whether a URL's host is this computer. */
export const isThisComputer = (hostname: string): boolean => /^(localhost|127\..*|\[::1\])$/.test(hostname)

/** The server a lane's model runs on, when it is your own; null when it is not. One that you have not listed in Settings goes by its address. */
export function ownServer(profile: ModelProfile, settings: Servers): ModelServer | null {
  const url = profile.baseUrl || (profile.provider === 'ollama' ? settings.ollamaUrl : '')
  if (profile.provider !== 'ollama' && !isOwnServer(url, settings)) return null
  return serverAt(url, settings.servers) ?? tidyServer({ id: '', name: '', url, apiKeyEnv: profile.apiKeyEnv ?? '' })
}

/** The server and the model a lane runs on, when the server is your own; null when it is not. */
export function ownModel(profile: ModelProfile, settings: Servers): string | null {
  const server = ownServer(profile, settings)
  if (!server) return null
  const { hostname, port, protocol } = new URL(server.url)
  const host = isThisComputer(hostname) ? 'localhost' : hostname
  const model = fileName(profile.model)
  return `${host}:${port || (protocol === 'https:' ? 443 : 80)} ${model.includes(':') ? model : `${model}:latest`}`
}

const usualSpeeds = new Map<string, Timed[]>()

/**
 * Watches how fast the model of a lane writes, where it runs on a server of
 * your own and no other lane slows it down; null elsewhere.
 */
export function writingSpeedOf(profile: ModelProfile, settings: Servers & Pick<AppSettings, 'lanesTakeTurns'>): WritingSpeed | null {
  const model = settings.lanesTakeTurns ? ownModel(profile, settings) : null
  if (!model) return null
  const usual = usualSpeeds.get(model) ?? []
  usualSpeeds.set(model, usual)
  return new WritingSpeed(usual)
}

/**
 * Connections that never hang up on a silent server. Node's own `fetch` gives
 * an answer up after five minutes without a byte, before its headers or in the
 * middle, and has no option to change that. It is undici inside, so this is
 * undici itself with both limits off. A server that is gone still ends the
 * request, because the connection breaks; one that is stuck ends when you
 * interrupt.
 */
export const patient = new Agent({ headersTimeout: 0, bodyTimeout: 0 })

/** `fetch` over such a connection. */
export const patientFetch = ((input: Parameters<typeof undiciFetch>[0], init?: Parameters<typeof undiciFetch>[1]) =>
  undiciFetch(input, { ...init, dispatcher: patient })) as unknown as typeof fetch

/** For the SDKs' own limit on the wait for an answer to begin, in milliseconds: a day. */
export const PATIENT_TIMEOUT = 24 * 3600 * 1000
