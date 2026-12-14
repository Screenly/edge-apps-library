import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { generateScreenlyObject, NETWORK_STORAGE_KEY } from './screenly-js.ts'
import { defaultScreenlyConfig } from './screenly-config.ts'
import { NETWORK_STORAGE_KEY as PANEL_NETWORK_KEY } from '../src/components/dev-tools/dev-server-config.ts'

type TestWindow = Window & {
  screenly?: { signalReadyForRendering: () => void; signalAbort?: () => void }
}

const testWindow = window as TestWindow

function runScreenlyJs() {
  new Function(generateScreenlyObject(defaultScreenlyConfig))()
}

const realFetch = window.fetch
let fetchSpy: ReturnType<typeof vi.fn>

function useFetchSpy() {
  beforeEach(() => {
    sessionStorage.clear()
    fetchSpy = vi.fn(() => Promise.resolve(new Response('ok')))
    window.fetch = fetchSpy as unknown as typeof fetch
  })

  afterEach(() => {
    window.fetch = realFetch
    delete testWindow.__screenlyDevServer
    Reflect.deleteProperty(window, 'screenly')
  })
}

describe('generated screenly.js signals', () => {
  useFetchSpy()

  test('records the first ready signal and dispatches screenly:ready once', () => {
    runScreenlyJs()
    const listener = vi.fn()
    window.addEventListener('screenly:ready', listener)

    testWindow.screenly!.signalReadyForRendering()
    testWindow.screenly!.signalReadyForRendering()
    window.removeEventListener('screenly:ready', listener)

    const state = testWindow.__screenlyDevServer!
    expect(state.readyAt).toEqual(expect.any(Number))
    expect(state.readyCalls).toBe(2)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  test('records skip requests and dispatches screenly:abort once', () => {
    runScreenlyJs()
    const listener = vi.fn()
    window.addEventListener('screenly:abort', listener)
    vi.spyOn(console, 'info').mockImplementation(() => {})

    testWindow.screenly!.signalAbort!()
    testWindow.screenly!.signalAbort!()
    window.removeEventListener('screenly:abort', listener)

    const state = testWindow.__screenlyDevServer!
    expect(state.abortAt).toEqual(expect.any(Number))
    expect(state.abortCalls).toBe(2)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('generated screenly.js network simulator', () => {
  useFetchSpy()

  test('leaves fetch alone while online', () => {
    runScreenlyJs()
    expect(testWindow.__screenlyDevServer!.network).toBe('online')
    expect(window.fetch).toBe(fetchSpy)
  })

  test('offline mode rejects cross-origin requests only', async () => {
    sessionStorage.setItem(NETWORK_STORAGE_KEY, 'offline')
    runScreenlyJs()

    await expect(window.fetch('https://api.example.com/data')).rejects.toThrow(
      new TypeError('Failed to fetch (simulated offline)'),
    )
    await window.fetch('/__screenly/config')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(navigator.onLine).toBe(false)
  })

  test.each(['offline', 'hang'])(
    '%s mode rejects an invalid URL instead of throwing',
    async (mode) => {
      sessionStorage.setItem(NETWORK_STORAGE_KEY, mode)
      runScreenlyJs()

      let request: Promise<Response> | undefined
      expect(() => {
        request = window.fetch('http://[')
      }).not.toThrow()
      await expect(request).rejects.toThrow(TypeError)
      expect(fetchSpy).not.toHaveBeenCalled()
    },
  )

  test('hang mode waits until the request is aborted', async () => {
    sessionStorage.setItem(NETWORK_STORAGE_KEY, 'hang')
    runScreenlyJs()

    const controller = new AbortController()
    const request = window.fetch('https://api.example.com/data', {
      signal: controller.signal,
    })
    controller.abort()

    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('NETWORK_STORAGE_KEY', () => {
  test('should match the key the panel writes', () => {
    expect(NETWORK_STORAGE_KEY).toBe(PANEL_NETWORK_KEY)
  })
})
