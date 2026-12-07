import type { CtbApi } from '@shared/api'

declare global {
  interface Window {
    /** The main process, as the preload script exposes it. */
    ctb: CtbApi
  }
}

export {}
