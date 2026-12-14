import { describe, it, expect, afterEach } from 'vitest'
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

    it('when dev tools are enabled, should add them as a direct child of body', () => {
      setUpContainer('<p>App</p>')

      initEdgeApp('app', options)

      const devTools = document.querySelectorAll('edge-app-devtools')
      expect(devTools).toHaveLength(1)
      expect(devTools[0].parentElement).toBe(document.body)
    })

    it('when the app placed dev tools inside its container, should move them out of the scaler', () => {
      setUpContainer('<edge-app-devtools></edge-app-devtools><p>App</p>')
      const own = document.querySelector('edge-app-devtools')

      initEdgeApp('app', options)

      expect(document.querySelectorAll('edge-app-devtools')).toHaveLength(1)
      expect(own!.parentElement).toBe(document.body)
      expect(own!.getAttribute('reference-width')).toBe('1920')
    })
  })
})
