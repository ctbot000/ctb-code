import type { Session, WebContents } from 'electron'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { OpenedPage, PageClock } from '@shared/types'
import { quoteLine, type OpenPage, type PageReport } from './tools/page'
import { displayPath, resolveInside } from './tools/paths'
import outline from './page-outline.js?raw'
import start from './page-start.js?raw'
import user from './page-user.js?page'

// A hidden window that a model opens its pages in (tools/page.ts).
//
// The page runs code that the model wrote, and nobody was asked about it, so
// the window is sealed. It has the lane's folder and nothing else: requests
// to http://localhost are answered from that folder, by this process and not
// over the network, and any other request is refused. The page cannot change
// a file, reach another program, ask for a permission or keep anything. Nor
// can it put anything on the user's screen: it opens no window, dialog or
// file picker, and makes no sound.
//
// Chromium's own debugger protocol reports what goes wrong in the page, with
// the line it happened on, and runs the model's script the way a browser's
// console does.

const ORIGIN = 'http://localhost'
/** How long a page may take to load, and to settle after that and after a script, in milliseconds. */
const LOAD_MS = 20_000
const SETTLE_MS = 500
/** How long a script may take. */
const SCRIPT_MS = 90_000
/** How long it may work without a pause: then it is taken to run without end. */
const BUSY_MS = 15_000
/** How long a script that has ended may leave steps to be done, in timers or without await. */
const LATE_MS = 5000
/** How long a page may take for all that is due when its clock is moved on, and how often it gets more time after that. */
const MOVE_MS = 10_000
const TICK_MS = 25
/** How long a page that has loaded may take to say what it shows. Long, for a computer that is busy with a model. */
const READ_MS = 10_000
/** The longest text of a page that is kept. The model sees the start and the end of it (tools/page.ts), so it has to reach the real end. */
const MOST_CHARS = 1_000_000

/** What page-start.js and page-user.js keep in a page. */
const OWN = "window[Symbol.for('CTB Code')]"
/** What page-user.js calls to have the clock moved on, and takes off the page before the script can see it. */
const MOVE_CLOCK = 'ctbCodeMoveClock'

/** The last opening in each lane's folder. The next one waits for it, since they share a session. */
const last = new Map<string, Promise<unknown>>()

export const openPage: OpenPage = (root, page, options) => {
  const next = (last.get(root) ?? Promise.resolve()).then(() => open(root, page, options))
  last.set(root, next.catch(() => {}))
  return next
}

/** What the window that is open in each folder asked for. */
const served = new Map<string, Served>()

/** A page that the window has shown. */
class Shown {
  /** The addresses it asked for, its own included. */
  readonly asked = new Set<string>()
  readonly errors: Problem[] = []
  constructor(readonly file: string) {}
}

class Served {
  /** The project's file for each address that was asked for. */
  readonly files = new Map<string, string>()
  readonly missing = new Set<string>()
  readonly outside = new Set<string>()
  /** The pages, one after the other: a script may follow a link, and a form that is sent loads its page anew. */
  readonly shown: Shown[]
  /** A link was followed, or a form sent, so the page is about to go. It lives on for a moment, and a script in it does, too. */
  leaving = false
  private begun = false
  /**
   * Where a file may be. A site often has a folder of its own in the project,
   * such as dist/ or public/. Its "/app.js" is then in that folder, or in one
   * above the page.
   */
  readonly folders: string[]

  constructor(page: string) {
    this.shown = [new Shown(page)]
    this.folders = page.split('/').map((_, i, parts) => parts.slice(0, i).join('/'))
  }

  /** The page that the window shows now. */
  get page(): Shown {
    return this.shown.at(-1)!
  }

  /** The window has loaded a page: the first one, or the next. A link to a page that is not there is a fault of the page it is on. */
  went(url: string): void {
    const file = this.files.get(pathOf(url))
    if (this.begun && file) {
      // The page before only led here. It does not need this file.
      this.page.asked.delete(pathOf(url))
      this.shown.push(new Shown(file))
      this.page.asked.add(pathOf(url))
    }
    this.begun = true
    this.leaving = false
  }

  /** Each page once, with the files it asked for and how much went wrong in it. */
  opened(): OpenedPage[] {
    const known = new Set(this.shown.flatMap(({ asked }) => [...asked]))
    // Chromium does not say which page a worker loads something for.
    const others = [...this.files.keys(), ...this.missing].filter((address) => !known.has(address))
    return [...Map.groupBy(this.shown, ({ file }) => file)].map(([path, times], i) => {
      const asked = [...new Set([...times.flatMap((page) => [...page.asked]), ...(i ? [] : others)])]
      const missing = asked.filter((address) => this.missing.has(address))
      const files = asked.flatMap((address) => this.files.get(address) ?? [])
      return { path, files: [...new Set([...files, ...missing])], errors: missing.length + times.flatMap((page) => page.errors).length }
    })
  }
}

async function open(root: string, page: string, { script, signal }: Parameters<OpenPage>[2]): Promise<PageReport> {
  signal.throwIfAborted()
  const { BrowserWindow } = await import('electron')
  const asked = new Served(page)
  served.set(root, asked)
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      session: await sealedSession(root),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      disableDialogs: true,
      backgroundThrottling: false,
      // The script presses buttons without being a user, which spares the user's clipboard. Sound needs no user then.
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  const { webContents } = window
  const messages: string[] = []
  let stopClock = () => {}
  const pause = () => within(SETTLE_MS, signal, new Promise(() => {}))
  try {
    webContents.setAudioMuted(true)
    webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    webContents.setWindowOpenHandler(({ url }) => {
      messages.push(`(opens a new window: ${shorten(url)})`)
      return { action: 'deny' }
    })
    webContents.on('will-navigate', (event, url) => {
      if (url.startsWith(`${ORIGIN}/`)) return
      messages.push(`(goes to ${url})`)
      event.preventDefault()
    })
    webContents.on('render-process-gone', (_event, { reason }) => asked.page.errors.push({ text: `The page crashed (${reason}).` }))
    // Before a window has a page, Chromium's debugger does not answer.
    await webContents.loadURL('about:blank')
    await watch(webContents, asked, messages)
    stopClock = await keepClock(webContents)

    // A page that failed to load has said why in its errors.
    const loaded = await within(LOAD_MS, signal, webContents.loadURL(`${ORIGIN}/${page.split('/').map(encodeURIComponent).join('/')}`).catch(() => {}))
    if (!loaded) await stopScripts(webContents, asked, `The page did not finish loading in ${LOAD_MS / 1000} seconds`)
    await pause()
    const before = asked.shown.length
    const ran = script === undefined ? undefined : await run(webContents, script, signal, asked, (details) => withItsLine(root, describeError(details, asked)))
    if (ran) await pause()
    const read = async () => (webContents.isDestroyed() ? null : within(READ_MS, signal, webContents.executeJavaScriptInIsolatedWorld(1, [{ code: `(${outline.trim()})(${MOST_CHARS})` }])))
    let shown = await read()
    if (!shown) {
      await stopScripts(webContents, asked, `The page did not respond for ${READ_MS / 1000} seconds`)
      shown = await read()
    }
    const url = webContents.getURL()
    const [own, ...then] = asked.opened()
    const next = asked.shown[before]
    return {
      errors: await Promise.all(asked.shown.flatMap(({ errors }) => errors).map((error) => withItsLine(root, error))),
      messages,
      missing: [...asked.missing],
      outside: [...asked.outside],
      files: own!.files,
      then,
      script: ran,
      led: next && (next.file === asked.shown[before - 1]!.file ? 'anew' : 'on'),
      at: (url.startsWith(`${ORIGIN}/`) && asked.files.get(pathOf(url))) || decoded(shorten(url)),
      shown: String(shown?.value ?? '')
    }
  } finally {
    stopClock()
    window.destroy()
  }
}

/**
 * Lets a script move the page's clock on (passTime in page-user.js). Chromium
 * can do that: it runs all that is due in that time at once, in its order. Then
 * it has the clock stand still until it gets more time. So from there on it gets
 * as much as goes by. Returns what ends that.
 */
async function keepClock({ debugger: chromium }: WebContents): Promise<() => void> {
  let ticking: NodeJS.Timeout | undefined
  let used = () => {}
  /** Gives the page so much time, and waits until it is used up. */
  const give = async (ms: number) => {
    const all = new Promise<void>((resolve) => (used = resolve))
    await chromium.sendCommand('Emulation.setVirtualTimePolicy', { policy: 'pauseIfNetworkFetchesPending', budget: ms, maxVirtualTimeTaskStarvationCount: 10_000 })
    return all
  }
  const move = async (ms: number) => {
    clearInterval(ticking)
    const there = await within(MOVE_MS, NEVER, give(ms))
    let last = performance.now()
    ticking = setInterval(() => {
      const now = performance.now()
      void give(now - last).catch(() => {})
      last = now
    }, TICK_MS)
    await chromium.sendCommand('Runtime.evaluate', { expression: `${OWN}.arrived(${there !== null})` })
  }
  chromium.on('message', (_event, method, params) => {
    if (method === 'Emulation.virtualTimeBudgetExpired') used()
    else if (method === 'Runtime.bindingCalled' && params.name === MOVE_CLOCK) void move(Number(params.payload)).catch(() => {})
  })
  await chromium.sendCommand('Runtime.addBinding', { name: MOVE_CLOCK })
  return () => clearInterval(ticking)
}

/** Ends whatever script the page is busy with, so that it can still be read. */
async function stopScripts({ debugger: chromium }: WebContents, asked: Served, what: string): Promise<void> {
  asked.page.errors.push({ text: `${what}: one of its scripts may be running without end.` })
  await within(1000, NEVER, chromium.sendCommand('Runtime.terminateExecution').catch(() => {}))
}

/** A session with the lane's folder in it and no way out. It is only in memory, and empty for every page. */
async function sealedSession(root: string): Promise<Session> {
  const { net, session } = await import('electron')
  const sealed = session.fromPartition(`open-page ${root}`)
  if (!sealed.protocol.isProtocolHandled('http')) {
    // Nothing should get this far. If it does, there is no such address.
    await sealed.setProxy({ mode: 'fixed_servers', proxyRules: '127.0.0.1:1', proxyBypassRules: '<-loopback>' })
    sealed.enableNetworkEmulation({ offline: true })
    sealed.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
    sealed.setPermissionCheckHandler(() => false)
    sealed.on('will-download', (event) => event.preventDefault())
    sealed.webRequest.onBeforeRequest(({ url }, answer) => {
      const inside = url.startsWith(`${ORIGIN}/`) || /^(data|blob|about):/.test(url)
      if (!inside) served.get(root)!.outside.add(url)
      answer({ cancel: !inside })
    })
    sealed.protocol.handle('http', async (request) => {
      const asked = served.get(root)!
      const path = pathOf(request.url)
      for (const folder of asked.folders) {
        try {
          let file = resolveInside(root, join(folder, path))
          if ((await stat(file)).isDirectory()) file = resolveInside(root, join(file, 'index.html'))
          const response = await net.fetch(pathToFileURL(file).href)
          asked.files.set(path, displayPath(root, file))
          return response
        } catch {
          // Not in this folder.
        }
      }
      if (path !== 'favicon.ico') asked.missing.add(path)
      return new Response('Not found', { status: 404 })
    })
  }
  await sealed.clearStorageData()
  await sealed.clearCache()
  return sealed
}

/** Notes what goes wrong in the page, and what it writes to the console. */
async function watch({ debugger: chromium }: WebContents, asked: Served, messages: string[]): Promise<void> {
  const thrown = new Map<number, Problem>()
  /** The frame that is the page itself. */
  let whole = ''
  chromium.attach('1.3')
  chromium.on('message', (_event, method, params) => {
    if (method === 'Runtime.exceptionThrown') {
      const error = describeError(params.exceptionDetails, asked)
      thrown.set(params.exceptionDetails.exceptionId, error)
      asked.page.errors.push(error)
    } else if (method === 'Runtime.exceptionRevoked') {
      // Somebody took care of it, only later.
      const { errors } = asked.page
      const at = errors.findIndex((error) => error === thrown.get(params.exceptionId))
      if (at >= 0) errors.splice(at, 1)
    } else if (method === 'Page.frameNavigated') {
      // One with a parent is a frame in the page.
      if (params.frame.parentId) return
      whole = params.frame.id
      asked.went(params.frame.url)
    } else if (method === 'Page.frameRequestedNavigation') {
      // Said at once, before the script that did it can go on.
      if (params.frameId === whole && params.disposition === 'currentTab') asked.leaving = true
    } else if (method === 'Network.requestWillBeSent') {
      // Also what the next page gets from memory, which nobody is asked for again.
      if (params.request.url.startsWith(`${ORIGIN}/`)) asked.page.asked.add(pathOf(params.request.url))
    } else if (method === 'Runtime.consoleAPICalled') {
      const text = params.args.map((arg: RemoteObject) => valueOf(arg)).join(' ')
      if (params.type === 'error' || params.type === 'assert') asked.page.errors.push({ text: `console.error: ${text}${placeOf(params.stackTrace?.callFrames, asked)}` })
      else messages.push(text)
    } else if (method === 'Log.entryAdded' && params.entry.level === 'error' && params.entry.source !== 'network') {
      asked.page.errors.push({ text: shorten(params.entry.text) })
    }
  })
  for (const domain of ['Runtime', 'Log', 'Page', 'Network']) await chromium.sendCommand(`${domain}.enable`)
  // Nobody looks at this window. Its page should not know, or a field would never hear that it has the focus.
  await chromium.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
  await chromium.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `{${start}}` })
}

/** Runs the model's script as the browser's console would, or, if it has a return, as a function. */
async function run(webContents: WebContents, script: string, signal: AbortSignal, asked: Served, describe: (details: ExceptionDetails) => Promise<string>): Promise<PageReport['script']> {
  const send = (method: string, params: object): Promise<{ value: Evaluated } | null> =>
    within(SCRIPT_MS, signal, webContents.debugger.sendCommand(`Runtime.${method}`, { ...params, awaitPromise: true }))
  const evaluate = (expression: string, replMode = false) => send('evaluate', { expression, replMode, timeout: BUSY_MS })
  const code = `{ const { setTimeout, clearTimeout } = ${OWN}; {${script}\n} }`
  try {
    await evaluate(user)
    let answer = await evaluate(code, true)
    if (/SyntaxError: Illegal return/.test(answer?.value.exceptionDetails?.exception?.description ?? '')) answer = await evaluate(`(async () => ${code})()`)
    // Small models put it all into an async function and call that. The console would not wait for it.
    const { type, subtype, objectId } = answer?.value.result ?? {}
    if (type === 'object' && /^(promise|array|undefined)$/.test(`${subtype}`) && !answer?.value.exceptionDetails) {
      answer = await send('callFunctionOn', { objectId, functionDeclaration: 'async function () { return await this }', returnByValue: true })
    }
    if (!answer) return { failed: `It did not finish in ${SCRIPT_MS / 1000} seconds.` }
    const { result, exceptionDetails } = answer.value
    const ask = async (what: string) => (await send('evaluate', { expression: `${OWN}.${what}`, returnByValue: true, timeout: BUSY_MS }).catch(() => null))?.value.result.value
    if (exceptionDetails) return { leaving: asked.leaving, failed: await describe(exceptionDetails), inVain: (await ask('inVain')) === true }
    return { returned: result.type === 'undefined' ? undefined : valueOf(result), ...((await ask(`settle(${LATE_MS})`)) as { late: boolean; added: boolean; inVain: boolean; clock?: PageClock } | undefined) }
  } catch (error) {
    if (signal.aborted) throw error
    const { message } = error as Error
    if (message.includes('navigated')) return { left: true }
    // All that Chromium says when it has stopped a script.
    if (message.includes('Internal error')) return { failed: `It worked for ${BUSY_MS / 1000} seconds without a pause, and was stopped.` }
    return { failed: message }
  }
}

interface Evaluated {
  result: RemoteObject
  exceptionDetails?: ExceptionDetails
}
interface RemoteObject {
  type: string
  subtype?: string
  objectId?: string
  value?: unknown
  unserializableValue?: string
  description?: string
  preview?: { properties: { name: string; value?: string }[] }
}
interface CallFrame {
  functionName: string
  url: string
  lineNumber: number
  columnNumber: number
}
interface ExceptionDetails {
  text: string
  url?: string
  lineNumber: number
  columnNumber: number
  exception?: RemoteObject
  stackTrace?: { callFrames: CallFrame[] }
}

function valueOf({ type, value, unserializableValue, description, preview }: RemoteObject): string {
  if (typeof value === 'string') return value
  if (value !== undefined) return JSON.stringify(value)
  const inside = description === 'Object' && preview ? `{ ${preview.properties.map((p) => `${p.name}: ${p.value}`).join(', ')} }` : undefined
  return unserializableValue ?? inside ?? description ?? type
}

/** Something that went wrong in the page, and where in the project it did. */
interface Problem {
  text: string
  at?: { file: string; line: number; column: number }
}

/** "Uncaught TypeError: … (js/game.js:12 in start)" */
function describeError(details: ExceptionDetails, asked: Served): Problem {
  const what = details.exception ? valueOf(details.exception).split('\n    at ')[0]! : details.text
  const frames = details.stackTrace?.callFrames ?? (details.url ? [{ ...details, functionName: '', url: details.url }] : [])
  const text = `${details.text.startsWith('Uncaught') && !what.startsWith('Uncaught') ? `${/^\S+/.exec(details.text)![0]} ` : ''}${shorten(what)}${placeOf(frames, asked)}`
  // A script can give itself any name, "../../secret.txt" too. So the line is read only from a file that the page was given.
  const [first] = inProject(frames)
  const file = first && asked.files.get(pathOf(first.url))
  return { text, ...(file ? { at: { file, line: first.lineNumber, column: first.columnNumber } } : {}) }
}

const inProject = (frames: CallFrame[]): CallFrame[] => frames.filter((frame) => frame.url.startsWith(`${ORIGIN}/`))
const fileOf = ({ url }: CallFrame, asked: Served): string => asked.files.get(pathOf(url)) ?? shorten(url)

/** Where in the project it happened: the innermost line, and the functions that led to it. */
function placeOf(frames: CallFrame[] | undefined, asked: Served): string {
  const inside = inProject(frames ?? []).slice(0, 3)
  if (!inside.length) return ''
  return ` (${inside.map((frame) => `${fileOf(frame, asked)}:${frame.lineNumber + 1}${frame.functionName ? ` in ${frame.functionName}` : ''}`).join(', from ')})`
}

async function withItsLine(root: string, { text, at }: Problem): Promise<string> {
  const lines = at ? await readFile(join(root, at.file), 'utf8').catch(() => '') : ''
  return at ? quoteLine(text, lines.split('\n')[at.line] ?? '', at.line, at.column) : text
}

/** For what has to be done even when the lane was stopped. */
const NEVER = new AbortController().signal

/** The file that an address in the project asks for. */
const pathOf = (url: string): string => decoded(new URL(url).pathname).slice(1)

/** The text without its percent codes. A page can put any text into an address, "50%" too, which is no such code. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** Addresses in the project, the way the model names its files. */
const shorten = (text: string): string => text.replaceAll(`${ORIGIN}/`, '')

/** The value of a promise, if it comes in time. A page that hangs must not hang the loop. */
async function within<T>(ms: number, signal: AbortSignal, promise: Promise<T>): Promise<{ value: T } | null> {
  signal.throwIfAborted()
  let stop = () => {}
  try {
    return await Promise.race([
      promise.then((value) => ({ value })),
      new Promise<null>((resolve, reject) => {
        const timer = setTimeout(() => resolve(null), ms)
        const abort = () => reject(signal.reason)
        signal.addEventListener('abort', abort, { once: true })
        stop = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
        }
      })
    ])
  } finally {
    stop()
  }
}
