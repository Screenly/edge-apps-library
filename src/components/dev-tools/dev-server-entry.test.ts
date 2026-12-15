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
    describe('when page has no dev tools', () => {
      let element: HTMLElement

      beforeEach(() => {
        element = mountDevServerTools()
      })

      it('should add one to page', () => {
        expect(document.querySelector('edge-app-devtools')).toBe(element)
      })

      it('should show it', () => {
        expect(element.style.display).toBe('block')
      })

      it('should start collapsed', () => {
        expect(
          element.shadowRoot!.querySelector<HTMLElement>('.info-panel__body')!
            .hidden,
        ).toBe(true)
      })

      it('should add dev server panel', () => {
        expect(
          element.shadowRoot!.querySelectorAll('.dev-server'),
        ).toHaveLength(1)
      })
    })

    describe('when app placed its own element', () => {
      let own: HTMLElement
      let element: HTMLElement

      beforeEach(() => {
        own = document.createElement('edge-app-devtools')
        document.body.append(own)
        element = mountDevServerTools()
      })

      it('should reuse it', () => {
        expect(element).toBe(own)
      })

      it('should not add second element', () => {
        expect(document.querySelectorAll('edge-app-devtools')).toHaveLength(1)
      })

      it('should add dev server panel to it', () => {
        expect(own.shadowRoot!.querySelectorAll('.dev-server')).toHaveLength(1)
      })
    })

    describe('when app placed its own element in scaled container', () => {
      let own: HTMLElement
      let element: HTMLElement

      beforeEach(() => {
        const scaler = document.createElement('auto-scaler')
        own = document.createElement('edge-app-devtools')
        scaler.append(own)
        document.body.append(scaler)
        element = mountDevServerTools()
      })

      it('should reuse it', () => {
        expect(element).toBe(own)
      })

      it('should move it to body', () => {
        expect(own.parentElement).toBe(document.body)
      })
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
