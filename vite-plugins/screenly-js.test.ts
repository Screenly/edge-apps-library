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
    it('when panel stores network mode, should use same key', () => {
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
      Reflect.deleteProperty(navigator, 'onLine')
    })

    describe('signalReadyForRendering', () => {
      it('when called twice, should record first call and count both', () => {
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
      it('when called twice, should record first call and count both', () => {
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

      it('when called, should log that app asked to be skipped', () => {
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
      const OFFLINE_ERROR = new TypeError('Failed to fetch (simulated offline)')

      function useNetwork(mode: string) {
        sessionStorage.setItem(NETWORK_STORAGE_KEY, mode)
        runScreenlyJs()
      }

      it('when online, should report network as online', () => {
        runScreenlyJs()

        expect(testWindow.__screenlyDevServer!.network).toBe('online')
      })

      it('when online, should leave fetch alone', () => {
        runScreenlyJs()

        expect(window.fetch).toBe(fetchSpy)
      })

      it('when offline, should reject cross-origin requests', async () => {
        useNetwork('offline')

        await expect(
          window.fetch('https://api.example.com/data'),
        ).rejects.toThrow(OFFLINE_ERROR)
      })

      it('when offline, should not send cross-origin requests', async () => {
        useNetwork('offline')

        await window.fetch('https://api.example.com/data').catch(() => {})

        expect(fetchSpy).not.toHaveBeenCalled()
      })

      it('when offline, should let same-origin requests through', async () => {
        useNetwork('offline')

        await window.fetch('/__screenly/config')

        expect(fetchSpy.mock.calls).toEqual([['/__screenly/config', undefined]])
      })

      it.each(['data:text/plain,hi', 'blob:https://example.com/1'])(
        'when offline, should let %s through',
        async (url) => {
          useNetwork('offline')

          await window.fetch(url)

          expect(fetchSpy.mock.calls).toEqual([[url, undefined]])
        },
      )

      describe('when offline and <base href> points to another origin', () => {
        let base: HTMLBaseElement

        beforeEach(() => {
          base = document.createElement('base')
          base.href = 'https://api.example.com/'
          document.head.append(base)
          useNetwork('offline')
        })

        afterEach(() => {
          base.remove()
        })

        it('should reject relative requests', async () => {
          await expect(window.fetch('data.json')).rejects.toThrow(OFFLINE_ERROR)
        })

        it('should not send relative requests', async () => {
          await window.fetch('data.json').catch(() => {})

          expect(fetchSpy).not.toHaveBeenCalled()
        })
      })

      it('when offline, should report navigator.onLine as false', () => {
        useNetwork('offline')

        expect(navigator.onLine).toBe(false)
      })

      describe.each(['offline', 'hang'])(
        'when %s and URL is invalid',
        (mode) => {
          beforeEach(() => {
            useNetwork(mode)
          })

          it('should not throw when called', () => {
            expect(() => {
              window.fetch('http://[').catch(() => {})
            }).not.toThrow()
          })

          // The message differs between engines, so check only the type.
          it('should reject with TypeError', async () => {
            await expect(window.fetch('http://[')).rejects.toThrow(TypeError)
          })

          it('should not send request', async () => {
            await window.fetch('http://[').catch(() => {})

            expect(fetchSpy).not.toHaveBeenCalled()
          })
        },
      )

      describe('when hanging and request is aborted', () => {
        let request: Promise<Response>
        let controller: AbortController

        beforeEach(() => {
          useNetwork('hang')
          controller = new AbortController()
          request = window.fetch('https://api.example.com/data', {
            signal: controller.signal,
          })
          controller.abort()
        })

        it('should reject with AbortError', async () => {
          await expect(request).rejects.toBe(controller.signal.reason)
        })

        it('should not send request', async () => {
          await request.catch(() => {})

          expect(fetchSpy).not.toHaveBeenCalled()
        })
      })
    })
  })
})
