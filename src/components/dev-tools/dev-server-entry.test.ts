import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mountDevServerTools } from './dev-server-entry'
import type { ScreenlyDevServerState } from './dev-server-config'

const idle: ScreenlyDevServerState = {
  readyAt: null,
  readyCalls: 0,
  abortAt: null,
  abortCalls: 0,
  network: 'online',
}

function badges(element: HTMLElement): (string | null)[] {
  return [...element.shadowRoot!.querySelectorAll('.badge')].map(
    (badge) => badge.textContent,
  )
}

describe('dev-server-entry', () => {
  beforeEach(() => {
    sessionStorage.clear()
    window.__screenlyDevServer = { ...idle }
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete window.__screenlyDevServer
    document.body.innerHTML = ''
  })

  describe('mountDevServerTools', () => {
    it('when the page has no dev tools, should add a collapsed one with the panel', () => {
      const element = mountDevServerTools()
      const root = element.shadowRoot!

      expect(document.querySelector('edge-app-devtools')).toBe(element)
      expect(element.style.display).toBe('block')
      expect(root.querySelector<HTMLElement>('.info-panel__body')!.hidden).toBe(
        true,
      )
      expect(root.querySelectorAll('.dev-server')).toHaveLength(1)
    })

    it('when the app placed its own element, should reuse it', () => {
      const own = document.createElement('edge-app-devtools')
      own.setAttribute('reference-width', '1080')
      document.body.append(own)

      const element = mountDevServerTools()

      expect(element).toBe(own)
      expect(document.querySelectorAll('edge-app-devtools')).toHaveLength(1)
      expect(element.shadowRoot!.querySelectorAll('.dev-server')).toHaveLength(
        1,
      )
    })

    it('when the app placed its own element in a scaled container, should move it to the body', () => {
      const scaler = document.createElement('auto-scaler')
      const own = document.createElement('edge-app-devtools')
      scaler.append(own)
      document.body.append(scaler)

      const element = mountDevServerTools()

      expect(element).toBe(own)
      expect(element.parentElement).toBe(document.body)
      expect(element.shadowRoot!.querySelectorAll('.dev-server')).toHaveLength(
        1,
      )
    })

    it('when called twice, should keep one panel', () => {
      mountDevServerTools()

      const element = mountDevServerTools()

      expect(element.shadowRoot!.querySelectorAll('.dev-server')).toHaveLength(
        1,
      )
    })

    it('when the network simulator is on, should show its mode as a badge', () => {
      window.__screenlyDevServer!.network = 'offline'

      expect(badges(mountDevServerTools())).toEqual(['offline'])
    })

    it('when the network is online, should show no badge', () => {
      expect(badges(mountDevServerTools())).toEqual([])
    })
  })
})
