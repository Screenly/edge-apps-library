import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { generateScreenlyObject, NETWORK_STORAGE_KEY } from './screenly-js.ts'
import { defaultScreenlyConfig } from './screenly-config.ts'
import { NETWORK_STORAGE_KEY as PANEL_NETWORK_KEY } from '../src/components/dev-tools/dev-server-config.ts'

type TestWindow = Window & {
  screenly?: { signalReadyForRendering: () => void; signalAbort?: () => void }
}

const testWindow = window as TestWindow
const realFetch = window.fetch

function runScreenlyJs() {
  new Function(generateScreenlyObject(defaultScreenlyConfig))()
}

describe('screenly-js', () => {
  describe('NETWORK_STORAGE_KEY', () => {
    it('should match the key the panel writes', () => {
      expect(NETWORK_STORAGE_KEY).toBe(PANEL_NETWORK_KEY)
    })
  })

  describe('generateScreenlyObject', () => {
    let fetchSpy: ReturnType<typeof vi.fn>

    beforeEach(() => {
      sessionStorage.clear()
      fetchSpy = vi.fn(() => Promise.resolve(new Response('ok')))
      window.fetch = fetchSpy as unknown as typeof fetch
    })

    afterEach(() => {
      window.fetch = realFetch
      vi.restoreAllMocks()
      delete testWindow.__screenlyDevServer
      Reflect.deleteProperty(window, 'screenly')
    })

    describe('signalReadyForRendering', () => {
      it('when called twice, should record the first call and count both', () => {
        runScreenlyJs()
        vi.spyOn(performance, 'now')
          .mockReturnValueOnce(812.4)
          .mockReturnValue(2000)

        testWindow.screenly!.signalReadyForRendering()
        testWindow.screenly!.signalReadyForRendering()

        expect(testWindow.__screenlyDevServer).toEqual({
          readyAt: 812,
          readyCalls: 2,
          abortAt: null,
          abortCalls: 0,
          network: 'online',
        })
      })

      it('when called twice, should dispatch screenly:ready once', () => {
        runScreenlyJs()
        const listener = vi.fn()
        window.addEventListener('screenly:ready', listener)

        testWindow.screenly!.signalReadyForRendering()
        testWindow.screenly!.signalReadyForRendering()
        window.removeEventListener('screenly:ready', listener)

        expect(listener).toHaveBeenCalledTimes(1)
      })
    })

    describe('signalAbort', () => {
      it('when called twice, should record the first call and count both', () => {
        runScreenlyJs()
        vi.spyOn(console, 'info').mockImplementation(() => {})
        vi.spyOn(performance, 'now')
          .mockReturnValueOnce(1499.6)
          .mockReturnValue(3000)

        testWindow.screenly!.signalAbort!()
        testWindow.screenly!.signalAbort!()

        expect(testWindow.__screenlyDevServer).toEqual({
          readyAt: null,
          readyCalls: 0,
          abortAt: 1500,
          abortCalls: 2,
          network: 'online',
        })
      })

      it('when called, should log that the app asked to be skipped', () => {
        runScreenlyJs()
        const info = vi.spyOn(console, 'info').mockImplementation(() => {})

        testWindow.screenly!.signalAbort!()

        expect(info).toHaveBeenCalledWith(
          '[dev server] The app asked the player to skip it (signalAbort).',
        )
      })

      it('when called twice, should dispatch screenly:abort once', () => {
        runScreenlyJs()
        vi.spyOn(console, 'info').mockImplementation(() => {})
        const listener = vi.fn()
        window.addEventListener('screenly:abort', listener)

        testWindow.screenly!.signalAbort!()
        testWindow.screenly!.signalAbort!()
        window.removeEventListener('screenly:abort', listener)

        expect(listener).toHaveBeenCalledTimes(1)
      })
    })

    describe('network simulator', () => {
      it('when online, should leave fetch alone', () => {
        runScreenlyJs()

        expect(testWindow.__screenlyDevServer!.network).toBe('online')
        expect(window.fetch).toBe(fetchSpy)
      })

      it('when offline, should reject cross-origin requests', async () => {
        sessionStorage.setItem(NETWORK_STORAGE_KEY, 'offline')
        runScreenlyJs()

        await expect(
          window.fetch('https://api.example.com/data'),
        ).rejects.toThrow(new TypeError('Failed to fetch (simulated offline)'))
        expect(fetchSpy).not.toHaveBeenCalled()
      })

      it('when offline, should let same-origin requests through', async () => {
        sessionStorage.setItem(NETWORK_STORAGE_KEY, 'offline')
        runScreenlyJs()

        await window.fetch('/__screenly/config')

        expect(fetchSpy.mock.calls).toEqual([['/__screenly/config', undefined]])
      })

      it.each(['data:text/plain,hi', 'blob:https://example.com/1'])(
        'when offline, should let %s through',
        async (url) => {
          sessionStorage.setItem(NETWORK_STORAGE_KEY, 'offline')
          runScreenlyJs()

          await window.fetch(url)

          expect(fetchSpy.mock.calls).toEqual([[url, undefined]])
        },
      )

      it('when offline and <base href> points to another origin, should reject relative requests', async () => {
        const base = document.createElement('base')
        base.href = 'https://api.example.com/'
        document.head.append(base)
        sessionStorage.setItem(NETWORK_STORAGE_KEY, 'offline')
        runScreenlyJs()

        try {
          await expect(window.fetch('data.json')).rejects.toThrow(
            new TypeError('Failed to fetch (simulated offline)'),
          )
          expect(fetchSpy).not.toHaveBeenCalled()
        } finally {
          base.remove()
        }
      })

      it('when offline, should report navigator.onLine as false', () => {
        sessionStorage.setItem(NETWORK_STORAGE_KEY, 'offline')
        runScreenlyJs()

        expect(navigator.onLine).toBe(false)
      })

      it.each(['offline', 'hang'])(
        'when %s and the URL is invalid, should reject instead of throwing',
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

      it('when hanging, should wait until the request is aborted', async () => {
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
  })
})
