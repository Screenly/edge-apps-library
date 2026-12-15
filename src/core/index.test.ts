import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { initEdgeApp } from './index'

function setUpContainer(html: string): void {
  document.body.innerHTML = `<div id="app">${html}</div>`
}

describe('core', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  describe('initEdgeApp', () => {
    const options = {
      referenceWidth: 1920,
      referenceHeight: 1080,
      enableDevTools: true,
    }

    it('when dev tools are enabled, should add them as direct child of body', () => {
      setUpContainer('<p>App</p>')

      initEdgeApp('app', options)

      expect(document.querySelector('edge-app-devtools')!.parentElement).toBe(
        document.body,
      )
    })

    it('when dev tools are enabled, should add one dev tools element', () => {
      setUpContainer('<p>App</p>')

      initEdgeApp('app', options)

      expect(document.querySelectorAll('edge-app-devtools')).toHaveLength(1)
    })

    describe('when app placed dev tools inside its container', () => {
      let own: Element

      beforeEach(() => {
        setUpContainer('<edge-app-devtools></edge-app-devtools><p>App</p>')
        own = document.querySelector('edge-app-devtools')!
        initEdgeApp('app', options)
      })

      it('should move them out of scaler to body', () => {
        expect(own.parentElement).toBe(document.body)
      })

      it('should not add second dev tools element', () => {
        expect(document.querySelectorAll('edge-app-devtools')).toHaveLength(1)
      })

      it('should give them reference size', () => {
        expect(own.getAttribute('reference-width')).toBe('1920')
      })
    })
  })
})
