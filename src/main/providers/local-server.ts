import { BlockList, isIP } from 'node:net'
import { Agent, fetch as undiciFetch } from 'undici'

// Servers on your own computer or network: Ollama, LM Studio, llama.cpp…
//
// They differ from a hosted API in two ways that matter here. They ask for no
// key. And they can go silent for a very long time and still be at work: while
// they read a long prompt, and, with Ollama, while the model writes a tool
// call, which is sent only once it is complete. At the 16 tokens a second a
// 9B model writes on a 16 GB Mac, a file of 5,000 tokens is five minutes
// without a byte.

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

const patient = new Agent({ headersTimeout: 0, bodyTimeout: 0 })

/**
 * `fetch` that never hangs up on a silent server. Node's own gives an answer
 * up after five minutes without a byte, before its headers or in the middle,
 * and has no option to change that. It is undici inside, so this is undici
 * itself with both limits off. A server that is gone still ends the request,
 * because the connection breaks; one that is stuck ends when you interrupt.
 */
export const patientFetch = ((input: Parameters<typeof undiciFetch>[0], init?: Parameters<typeof undiciFetch>[1]) =>
  undiciFetch(input, { ...init, dispatcher: patient })) as unknown as typeof fetch

/** For the SDKs' own limit on the wait for an answer to begin, in milliseconds: a day. */
export const PATIENT_TIMEOUT = 24 * 3600 * 1000
