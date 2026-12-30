// Publishes a CTB Code session for reading on the web: writes
// docs/sessions/<slug>.json, which the site shows with the session viewer
// (the app's own components, read-only; see scripts/build-pages.mjs).
//
//   node scripts/export-session.mjs <session id | path to its .json> <slug> [--out <dir>]
//
// What goes in: the session as the app shows it (lanes, transcripts, meters,
// and each lane's whole trace, from the session's trace log) and each lane's
// changes, taken from its workspace, so run this before removing the lanes.
// A session saved before the trace log kept only its newest 200 entries per
// lane. A session saved before transcripts marked each model request gets its
// markers back here, as the app does when it opens one. Node strips the types
// of the TypeScript it imports (Node 22.18 or later). What stays out:
// the engines' saved state, and personal details. Your home folder becomes
// ~, your user name, host name and git email are replaced, and so are the
// addresses, names, key variables and folders of servers of your own. API
// keys and cookies in recorded HTTP headers are removed. So are the account,
// plan and limits that Claude Code reports, and what your own slash commands
// are for.
// A tool result can still hold anything a command printed, so read the file
// before you publish it.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { homedir, hostname, tmpdir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withStepMarkers } from '../src/main/agent/steps.ts'
import { readTraceLog, savedTrace, traceLogPath } from '../src/main/trace-log.ts'

const SECRET_HEADERS = /^(authorization|proxy-authorization|x-api-key|api-key|cookie|set-cookie)$/i
/** What Claude Code says of the login it runs under: who it is, its plan, and how much of it is used. */
const ACCOUNT = /^(account|(stored_login_)?organization_?(uu)?id|account_?(uu)?id|credential_expires_at|rate_limit_info|coldResumeQuota)$/i
/** Claude's thinking as only Anthropic can read it, in random letters. They mean nothing to a reader, and by chance spell a name. */
const SEALED = /^(signature|encrypted_content)$/
/** A command or skill from your own .claude folder or the project's, as Claude Code lists it. */
const OWN_COMMAND = /\((project|user|local)\)$/

/** Where the app keeps its data: Electron's userData for "CTB Code", or CTB_CODE_USER_DATA. */
function userDataDir() {
  if (process.env.CTB_CODE_USER_DATA) return process.env.CTB_CODE_USER_DATA
  const home = homedir()
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'CTB Code')
  if (process.platform === 'win32') return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'CTB Code')
  return join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'CTB Code')
}

function git(cwd, args, env = {}) {
  return execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 })
}

/** A lane's changes since it started, computed as the app's Changes tab does (workdirDiff in workspace.ts). */
function laneDiff(workdir) {
  if (!workdir?.isGitRepo || !workdir.baseCommit || !existsSync(workdir.path)) return null
  const top = git(workdir.path, ['rev-parse', '--show-toplevel']).trim()
  const scratch = mkdtempSync(join(tmpdir(), 'ctb-export-'))
  const env = { GIT_INDEX_FILE: join(scratch, 'index') }
  try {
    git(top, ['read-tree', 'HEAD'], env)
    git(top, ['add', '-A'], env)
    return {
      stat: git(top, ['diff', '--cached', '--stat', workdir.baseCommit], env),
      patch: git(top, ['diff', '--cached', workdir.baseCommit], env)
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The host in an address, without the brackets of an IPv6 one; '' when it is no address. */
const hostOf = (url) => (URL.canParse(url) ? new URL(url).hostname.replace(/^\[|\]$/g, '') : '')
const THIS_COMPUTER = /^(localhost|127\..*|::1|0\.0\.0\.0)$/
/** An address in your own network, as no hosted API has one: a bare IP address, or a name that means nothing elsewhere. */
const isPrivate = (host) => host !== '' && (isIP(host) > 0 || !host.includes('.') || /\.(local|lan|internal|home\.arpa|ts\.net)$/.test(host))

/** The servers of your own that a session may name: those in Settings, and what else its lanes ran on. */
export function ownServers(settings, profiles) {
  const others = profiles.filter(({ baseUrl }) => isPrivate(hostOf(baseUrl ?? ''))).map(({ baseUrl, apiKeyEnv }) => ({ name: '', url: baseUrl, apiKeyEnv }))
  return [...(settings.servers ?? []), ...others].filter(({ url }) => !THIS_COMPUTER.test(hostOf(url)))
}

/**
 * What to take out of every string: `replacements` ([text or pattern,
 * replacement], most specific first), and the plain `needles` that must not
 * be left anywhere afterwards.
 */
export function personalDetails({ home = homedir(), user = userInfo().username, host = hostname(), email, servers = [], profiles = [], folders = [] } = {}) {
  if (email === undefined) {
    try {
      email = execFileSync('git', ['config', '--global', 'user.email'], { encoding: 'utf8' }).trim()
    } catch {
      email = ''
    }
  }
  const replacements = [[MODEL_FOLDER, '$1'], [home, '~']]
  const needles = [home]
  if (email) {
    replacements.push([email, 'you@example.com'])
    needles.push(email)
  }
  const shortHost = host.replace(/\.local$/, '')
  if (shortHost.length > 3 && shortHost !== 'localhost') {
    replacements.push([new RegExp(`\\b${escapeRegExp(shortHost)}(\\.local)?\\b`, 'g'), 'host'])
    needles.push(shortHost)
  }
  if (user.length > 2 && user !== 'user') {
    replacements.push([new RegExp(`\\b${escapeRegExp(user)}\\b`, 'g'), 'user'])
    needles.push(user)
  }
  // A model called by its file, and what is made of that name: a profile's id, and a lane's folder.
  for (const folder of folders) {
    replacements.push([folder, ''], [cutOff(folder), ''], [`${dashed(folder)}-`, ''])
    for (const { label } of profiles) if (label.includes(folder)) replacements.push([laneSlug(label), laneSlug(label.replace(folder, ''))])
    needles.push(folder, dashed(folder))
  }
  for (const { name, url, apiKeyEnv } of servers) {
    for (const [text, replacement] of [[hostOf(url), 'own-server'], [apiKeyEnv, 'OWN_SERVER_KEY'], [name, 'Own server'], [laneSlug(name), 'own-server']]) {
      if (!text) continue
      replacements.push([new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(text)}(?![A-Za-z0-9])`, 'g'), replacement])
      needles.push(text)
    }
  }
  return { replacements, needles }
}

/** Where a model's file lies on the computer that runs it: llama.cpp's server names the model so, in every piece of an answer. */
const MODEL_FOLDER = /(^|[\s"'=(])\/(?:(?!\.gguf)[^"\n])*\/(?=[^"/\n]+\.gguf\b)/g

/** The folders with models' files that a recording names. A profile may have only the model's own name: then they are in the server's answers. */
export function modelFolders(text) {
  return [...new Set([...text.matchAll(MODEL_FOLDER)].map(([found, before]) => found.slice(before.length)))]
}

/** A folder of which only one end is left, because the trace leaves out the middle of a long text, or its end (lane.ts). */
function cutOff(folder) {
  const ends = (pick) => Array.from({ length: folder.length - 3 }, (_, i) => escapeRegExp(pick(folder.length - 1 - i))).join('|')
  const start = `(?:${ends((n) => folder.slice(0, n))})`
  return new RegExp(`${start}(?=\\n… \\[\\d+ characters not shown\\])|(?<="model":")${start}$|(?<=characters not shown\\] …\\n)(?:${ends((n) => folder.slice(-n))})`, 'g')
}

const dashed = (text) => text.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')
/** What a lane's folder and branch begin with: the start of its name (slug in workspace.ts). */
const laneSlug = (name) => dashed(name.toLowerCase()).slice(0, 24).replace(/-$/, '')

/** The first needle still in `text` (case ignored, slashes escaped or not), with some context, or null. */
export function leftover(text, needles) {
  const lower = text.toLowerCase()
  for (const needle of needles) {
    for (const form of new Set([needle, needle.replaceAll('/', '\\/')])) {
      const at = lower.indexOf(form.toLowerCase())
      if (at >= 0) return `${needle} in "…${text.slice(Math.max(0, at - 40), at + form.length + 40)}…"`
    }
  }
  return null
}

/** A deep copy of `value` with personal details replaced, and secret headers and account details removed. */
export function scrub(value, replacements, key = '') {
  if (ACCOUNT.test(key) && value != null) return '[removed]'
  if (SEALED.test(key) && value) return '[removed]'
  if (typeof value === 'string') {
    if (SECRET_HEADERS.test(key)) return /^bearer /i.test(value) ? 'Bearer [removed]' : '[removed]'
    let text = value
    for (const [pattern, replacement] of replacements) {
      text = typeof pattern === 'string' ? text.split(pattern).join(replacement) : text.replace(pattern, replacement)
    }
    return text
  }
  if (Array.isArray(value)) return value.map((item) => scrub(item, replacements, key))
  if (value && typeof value === 'object') {
    const own = typeof value.name === 'string' && OWN_COMMAND.test(value.description ?? '')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [scrub(k, replacements), own && /description$/i.test(k) ? '[removed]' : scrub(v, replacements, k)])
    )
  }
  return value
}

/** The recording the viewer reads: the session as the app shows it (its trace from `log`, read by readTraceLog), and each lane's diff. */
export function recordingOf(saved, diffs, app, log = new Map()) {
  const { id, title, folder, createdAt, updatedAt } = saved
  const lanes = saved.lanes.map((lane) => withStepMarkers({ ...lane.snapshot, trace: savedTrace(log, lane.snapshot) }, lane.engineState))
  return { version: 1, session: { id, title, folder, createdAt, updatedAt, lanes }, diffs, app }
}

function main() {
  const args = process.argv.slice(2)
  const outAt = args.indexOf('--out')
  const outDir = outAt >= 0 ? args.splice(outAt, 2)[1] : 'docs/sessions'
  const [source, slug] = args
  if (!source || !slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug) || !outDir) {
    console.error('Usage: node scripts/export-session.mjs <session id | path to its .json> <slug> [--out <dir>]\nThe slug names the page, e.g. 2026-12-16-daily-reward.')
    process.exit(1)
  }
  const data = userDataDir()
  const file = source.endsWith('.json') ? resolve(source) : join(data, 'sessions', `${source}.json`)
  const saved = JSON.parse(readFileSync(file, 'utf8'))

  const diffs = {}
  for (const lane of saved.lanes) {
    const diff = laneDiff(lane.workdir)
    if (!diff) console.warn(`No changes recorded for ${lane.snapshot.profile.label}: its workspace no longer exists.`)
    diffs[lane.snapshot.id] = diff ?? { stat: "(This lane's workspace was gone when the session was recorded, so its changes are not included.)", patch: '' }
  }

  let settings = {}
  try {
    settings = JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8'))
  } catch {
    /* no settings saved: defaults */
  }
  const maxStepsPerTurn = settings.maxStepsPerTurn ?? 40 // the app's default (settings.ts)
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

  const profiles = saved.lanes.map((lane) => lane.snapshot.profile)
  const recording = recordingOf(saved, diffs, { version: pkg.version, maxStepsPerTurn }, readTraceLog(traceLogPath(file)))
  const { replacements, needles } = personalDetails({ servers: ownServers(settings, profiles), profiles, folders: modelFolders(JSON.stringify(recording)) })
  const text = JSON.stringify(scrub(recording, replacements))
  // Belt and braces: nothing personal may survive, not even inside a word.
  const left = leftover(text, needles)
  if (left) throw new Error(`A personal detail survived scrubbing: ${left}. Not writing the file.`)

  mkdirSync(outDir, { recursive: true })
  const target = join(outDir, `${slug}.json`)
  writeFileSync(target, text + '\n')
  const lanes = saved.lanes.map((lane) => lane.snapshot.profile.label).join(', ')
  console.log(`Wrote ${target}: "${saved.title}", ${saved.lanes.length} lane(s) (${lanes}), ${(text.length / 1024 / 1024).toFixed(1)} MB.`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
