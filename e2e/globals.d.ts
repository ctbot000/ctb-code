import type { CtbApi } from '../src/shared/api'

// page.evaluate() callbacks run inside the app's page, where the preload
// script has put the API on window.ctb. The tests are type-checked with the
// Node config (no DOM), so declare just that.
declare global {
  var window: { ctb: CtbApi }
}

export {}
