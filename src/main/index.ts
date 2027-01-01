import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHANNELS, type AppInfo } from '@shared/api'
import type { AppSettings, NewSessionRequest, PermissionMode, PermissionResponse, ServerStatus } from '@shared/types'
import { BUILD, isBehind, restartNotice } from './build'
import { hostModels } from './providers/host-lists'
import { SessionManager } from './sessions'
import { providerStatus, SettingsStore } from './settings'
import { folderInfo, workspacesRoot } from './workspace'

// The main process: it owns the window, the agents and everything on disk.
// The page (renderer) asks for things over IPC; the handlers below are the
// complete list of what it can ask for.

const here = dirname(fileURLToPath(import.meta.url))
/** The folder the app was started from is the repository it was built in. */
const build = BUILD ? { info: BUILD, isBehind: () => isBehind(BUILD!, app.getAppPath()) } : undefined
let window: BrowserWindow | null = null
let sessions: SessionManager
let settings: SettingsStore

function send(channel: string, payload: unknown): void {
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1560,
    height: 980,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'CTB Code',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#262624' : '#faf9f5',
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })
  window.once('ready-to-show', () => window?.show())
  // Links open in your browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window?.webContents.getURL()) event.preventDefault()
  })
  if (process.env['ELECTRON_RENDERER_URL']) void window.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void window.loadFile(join(here, '../renderer/index.html'))
  window.on('closed', () => (window = null))
}

function claudeCodeVersion(): string {
  try {
    const entry = createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk')
    return (JSON.parse(readFileSync(join(dirname(entry), 'package.json'), 'utf8')) as { claudeCodeVersion?: string }).claudeCodeVersion ?? ''
  } catch {
    return ''
  }
}

function registerIpc(): void {
  const handle = (channel: string, fn: (...args: any[]) => unknown) => ipcMain.handle(channel, (_event, ...args) => fn(...args))

  handle(CHANNELS.appInfo, (): AppInfo => ({
    version: app.getVersion(),
    build: BUILD,
    platform: process.platform,
    workspacesRoot: workspacesRoot(),
    electron: process.versions.electron ?? '',
    node: process.versions.node,
    claudeCodeVersion: claudeCodeVersion()
  }))
  handle(CHANNELS.newerCode, async () => (build && (await build.isBehind()) ? restartNotice(build.info) : null))
  handle(CHANNELS.getSettings, () => settings.get())
  handle(CHANNELS.setSettings, (next: AppSettings) => settings.set(next))
  handle(CHANNELS.resetProfiles, () => settings.resetProfiles())
  handle(CHANNELS.providerStatus, async (known?: ServerStatus[]) => {
    const found = await providerStatus(settings.get(), known)
    settings.follow(found.servers)
    return found
  })

  handle(CHANNELS.hostModels, (again?: boolean) => hostModels(again))

  handle(CHANNELS.pickFolder, async () => {
    const result = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a project folder' })
    if (result.canceled || !result.filePaths[0]) return null
    return folderInfo(result.filePaths[0])
  })
  handle(CHANNELS.folderInfo, (path: string) => folderInfo(path))

  handle(CHANNELS.listSessions, () => sessions.list())
  handle(CHANNELS.createSession, (request: NewSessionRequest) => sessions.create(request))
  handle(CHANNELS.openSession, (id: string) => sessions.open(id))
  handle(CHANNELS.deleteSession, (id: string) => sessions.delete(id))
  handle(CHANNELS.renameSession, (id: string, title: string) => sessions.rename(id, title))

  handle(CHANNELS.addLane, (sessionId: string, profileId: string) => sessions.addLane(sessionId, profileId))
  handle(CHANNELS.removeLane, (sessionId: string, laneId: string) => sessions.removeLane(sessionId, laneId))
  handle(CHANNELS.sendPrompt, (sessionId: string, laneIds: string[], text: string) => sessions.sendPrompt(sessionId, laneIds, text))
  handle(CHANNELS.interrupt, (sessionId: string, laneId: string) => sessions.interrupt(sessionId, laneId))
  handle(CHANNELS.respond, (sessionId: string, laneId: string, response: PermissionResponse) => sessions.respond(sessionId, laneId, response))
  handle(CHANNELS.setPermissionMode, (sessionId: string, laneId: string, mode: PermissionMode) => sessions.setPermissionMode(sessionId, laneId, mode))
  handle(CHANNELS.setStepMode, (sessionId: string, laneId: string, on: boolean) => sessions.setStepMode(sessionId, laneId, on))
  handle(CHANNELS.step, (sessionId: string, laneId: string, gateId: string) => sessions.step(sessionId, laneId, gateId))
  handle(CHANNELS.compact, (sessionId: string, laneId: string) => sessions.compact(sessionId, laneId))
  handle(CHANNELS.diff, (sessionId: string, laneId: string) => sessions.diff(sessionId, laneId))
  handle(CHANNELS.revealLane, async (sessionId: string, laneId: string) => {
    await shell.openPath(sessions.workdirOf(sessionId, laneId))
  })
  handle(CHANNELS.openExternal, async (url: string) => {
    if (/^https?:\/\//.test(url)) await shell.openExternal(url)
  })
}

app.setName('CTB Code')
// Chromium needs no addresses from the internet: the app's page is local, and
// model servers are called from Node. Without this, a page that a model opens
// (open-page.ts) could still have names looked up, and put text into them.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1')
// Tests (and anyone who wants a second, separate setup) can point the app at
// another data folder.
if (process.env['CTB_CODE_USER_DATA']) app.setPath('userData', process.env['CTB_CODE_USER_DATA'])

void app.whenReady().then(() => {
  settings = new SettingsStore(join(app.getPath('userData'), 'settings.json'))
  sessions = new SessionManager(join(app.getPath('userData'), 'sessions'), settings, send, build)
  registerIpc()
  createWindow()
  app.on('activate', () => {
    if (!window) createWindow()
  })
})

let quitting = false
app.on('before-quit', (event) => {
  if (quitting || !sessions) return
  // Save everything and stop the agents (Claude Code processes) before exiting.
  event.preventDefault()
  quitting = true
  sessions.flushAll()
  void sessions.disposeAll().finally(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
