import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import './dev-tools'
import type { DevToolsSection, EdgeAppDevToolsElement } from './dev-tools'

function createDevTools({
  devServer = true,
  collapsedByDefault = false,
} = {}): EdgeAppDevToolsElement {
  const element = document.createElement(
    'edge-app-devtools',
  ) as EdgeAppDevToolsElement
  element.collapsedByDefault = collapsedByDefault
  if (devServer) element.setAttribute('dev-server', '')
  document.body.append(element)
  return element
}

function createSection(): DevToolsSection & {
  connect: ReturnType<typeof vi.fn>
} {
  const element = document.createElement('div')
  element.className = 'section'
  element.innerHTML = '<input name="site_id">'
  return { element, connect: vi.fn(), disconnect: vi.fn() }
}

function pressD(target: EventTarget = window) {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'd', bubbles: true, composed: true }),
  )
}

describe('dev-tools', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  afterEach(() => {
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/')
  })

  describe('<edge-app-devtools> visibility', () => {
    it('when it has no dev-server attribute, should stay hidden even with ?dev=true', () => {
      window.history.replaceState(null, '', '/?dev=true')
      const element = createDevTools({ devServer: false })

      expect(element.style.display).toBe('none')
    })

    it('when it has no dev-server attribute, should ignore the D key', () => {
      const element = createDevTools({ devServer: false })

      pressD()

      expect(element.style.display).toBe('none')
    })

    it('when the dev-server attribute is removed, should hide', () => {
      const element = createDevTools()

      element.removeAttribute('dev-server')

      expect(element.style.display).toBe('none')
    })

    it('when the dev-server attribute is removed, should stop handling the D key', () => {
      const element = createDevTools()
      element.removeAttribute('dev-server')

      pressD()

      expect(element.style.display).toBe('none')
    })
  })

  describe('<edge-app-devtools> D key', () => {
    it('when D is pressed, should hide the panel', () => {
      const element = createDevTools()

      pressD()

      expect(element.style.display).toBe('none')
    })

    it('when D is typed into an input, should keep the panel shown', () => {
      const element = createDevTools()
      const section = createSection()
      element.attachSection(section)

      pressD(section.element.querySelector('input')!)

      expect(element.style.display).toBe('block')
    })
  })

  describe('<edge-app-devtools> collapsing', () => {
    describe('when collapsedByDefault is set', () => {
      let root: ShadowRoot

      beforeEach(() => {
        root = createDevTools({ collapsedByDefault: true }).shadowRoot!
      })

      it('should hide body', () => {
        expect(
          root.querySelector<HTMLElement>('.info-panel__body')!.hidden,
        ).toBe(true)
      })

      it('should mark collapse button as not expanded', () => {
        expect(
          root.querySelector('.collapse')!.getAttribute('aria-expanded'),
        ).toBe('false')
      })

      it('should label collapse button to expand', () => {
        expect(
          root.querySelector('.collapse')!.getAttribute('aria-label'),
        ).toBe('Expand dev tools')
      })
    })

    describe('when collapse button is clicked', () => {
      let root: ShadowRoot

      beforeEach(() => {
        root = createDevTools({ collapsedByDefault: true }).shadowRoot!
        root.querySelector<HTMLButtonElement>('.collapse')!.click()
      })

      it('should show body', () => {
        expect(
          root.querySelector<HTMLElement>('.info-panel__body')!.hidden,
        ).toBe(false)
      })

      it('should remember choice for session', () => {
        expect(sessionStorage.getItem('screenly-devtools:collapsed')).toBe(
          'false',
        )
      })
    })

    it('when the header is clicked, should toggle the body', () => {
      const root = createDevTools({ collapsedByDefault: true }).shadowRoot!
      const body = root.querySelector<HTMLElement>('.info-panel__body')!

      root.querySelector<HTMLElement>('.info-panel__title')!.click()

      expect(body.hidden).toBe(false)
    })
  })

  describe('attachSection', () => {
    it('when dev-server attribute is set, should connect section', () => {
      const element = createDevTools()
      const section = createSection()

      element.attachSection(section)

      expect(section.connect).toHaveBeenCalledTimes(1)
    })

    it('when dev-server attribute is set, should show section', () => {
      const element = createDevTools()
      const section = createSection()

      element.attachSection(section)

      expect(element.shadowRoot!.contains(section.element)).toBe(true)
    })

    it('when a section is already attached, should ignore the second one', () => {
      const element = createDevTools()
      element.attachSection(createSection())

      element.attachSection(createSection())

      expect(element.shadowRoot!.querySelectorAll('.section')).toHaveLength(1)
    })
  })

  describe('setBadge', () => {
    it('when given text, should show one badge with it', () => {
      const element = createDevTools()

      element.setBadge('offline')

      const badges = element.shadowRoot!.querySelectorAll('.badge')
      expect([...badges].map((badge) => badge.textContent)).toEqual(['offline'])
    })

    it('when given null, should clear the badge', () => {
      const element = createDevTools()
      element.setBadge('offline')

      element.setBadge(null)

      expect(element.shadowRoot!.querySelectorAll('.badge')).toHaveLength(0)
    })
  })
})
