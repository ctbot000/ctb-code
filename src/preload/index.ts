import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { CHANNELS, type CtbApi } from '../shared/api'

// The preload script runs before the page, with access to Electron's IPC.
// It hands the page a small, fixed API (window.ctb) and nothing more.

function invoker(channel: string) {
  return (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
}

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const handler = (_event: IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  ...Object.fromEntries(Object.entries(CHANNELS).map(([name, channel]) => [name, invoker(channel)])),
  onLaneEvents: (listener) => subscribe('lane:events', listener),
  onSessionsChanged: (listener) => subscribe('sessions:changed', listener)
} as CtbApi

contextBridge.exposeInMainWorld('ctb', api)
