import type { BaseScreenlyMockData } from './screenly-config.ts'

// Same value as in src/; the published package doesn't ship src/.
export const NETWORK_STORAGE_KEY = 'screenly-devtools:network'

const DEV_SERVER_STATE = `
    window.__screenlyDevServer = (function () {
      var read = function (key) {
        try {
          return window.sessionStorage.getItem(key)
        } catch (error) {
          return null
        }
      }
      var mode = read(${JSON.stringify(NETWORK_STORAGE_KEY)})
      var state = {
        readyAt: null,
        readyCalls: 0,
        abortAt: null,
        abortCalls: 0,
        network: mode === 'offline' || mode === 'hang' ? mode : 'online'
      }
      if (state.network === 'online') return state

      // Only cross-origin network requests fail: on a device the app's own
      // files are local, and data: and blob: URLs never touch the network.
      var realFetch = window.fetch.bind(window)
      var abortError = function (signal) {
        return signal.reason !== undefined
          ? signal.reason
          : new DOMException('The operation was aborted.', 'AbortError')
      }
      // Like native fetch, report every failure as a rejected promise, never a throw.
      window.fetch = function (input, init) {
        try {
          var url = input instanceof Request ? input.url : String(input)
          // Resolve like fetch does, against <base href> if the page sets one.
          var target = new URL(url, document.baseURI)
          var isNetwork = target.protocol === 'http:' || target.protocol === 'https:'
          if (!isNetwork || target.origin === window.location.origin) {
            return realFetch(input, init)
          }
        } catch (error) {
          return Promise.reject(error)
        }
        var signal = (init && init.signal) || (input instanceof Request ? input.signal : null)
        if (signal && signal.aborted) return Promise.reject(abortError(signal))
        if (mode === 'offline') {
          return Promise.reject(new TypeError('Failed to fetch (simulated offline)'))
        }
        return new Promise(function (_resolve, reject) {
          if (!signal) return
          signal.addEventListener('abort', function () {
            reject(abortError(signal))
          }, { once: true })
        })
      }
      if (mode === 'offline') {
        try {
          Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: function () { return false } })
        } catch {
          // Some browsers don't allow overriding onLine; fetch is still simulated.
        }
      }
      return state
    })()
`

const SIGNAL_ABORT = `
    window.screenly.signalAbort = function () {
      var state = window.__screenlyDevServer
      state.abortCalls += 1
      if (state.abortAt === null) {
        state.abortAt = Math.round(performance.now())
        console.info('[dev server] The app asked the player to skip it (signalAbort).')
        window.dispatchEvent(new CustomEvent('screenly:abort', { detail: { abortAt: state.abortAt } }))
      }
    }
`

export function generateScreenlyObject(config: BaseScreenlyMockData): string {
  return `
    // Generated screenly.js for development mode
${DEV_SERVER_STATE}
    window.screenly = {
      signalReadyForRendering: function () {
        var state = window.__screenlyDevServer
        state.readyCalls += 1
        if (state.readyAt === null) {
          state.readyAt = Math.round(performance.now())
          window.dispatchEvent(new CustomEvent('screenly:ready', { detail: { readyAt: state.readyAt } }))
        }
      },
      metadata: ${JSON.stringify(config.metadata, null, 2)},
      settings: ${JSON.stringify(config.settings, null, 2)},
      cors_proxy_url: ${JSON.stringify(config.cors_proxy_url)}
    }

${SIGNAL_ABORT}
  `
}
