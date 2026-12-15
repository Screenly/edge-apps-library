import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  changedFields,
  describeReadySignal,
  describeSkipSignal,
  DevServerPanel,
  GROUP_STORAGE_KEY,
} from './dev-server-panel'
import {
  NETWORK_STORAGE_KEY,
  type DevServerConfig,
  type ScreenlyDevServerState,
} from './dev-server-config'

const config: DevServerConfig = {
  ready_signal: true,
  settings: [
    {
      key: 'state',
      title: 'State',
      type: 'string',
      input: 'select',
      default_value: 'all',
      optional: true,
      is_global: false,
      help_text: '',
      advanced: false,
      options: [
        { label: 'Everywhere', value: 'all' },
        { label: 'Ohio', value: 'Ohio' },
      ],
    },
    {
      key: 'site_id',
      title: 'Site',
      type: 'string',
      input: 'string',
      default_value: '',
      optional: true,
      is_global: false,
      help_text: '',
      advanced: true,
    },
  ],
  values: { state: 'all', site_id: '' },
  metadata: {
    coordinates: [41.88, -87.63],
    hostname: 'dev',
    screen_name: 'Lobby',
    hardware: 'x86',
    location: 'Chicago',
    screenly_version: 'dev',
    tags: ['Lobby'],
  },
}

const idle: ScreenlyDevServerState = {
  readyAt: null,
  readyCalls: 0,
  abortAt: null,
  abortCalls: 0,
  network: 'online',
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
}

async function connectPanel(): Promise<DevServerPanel> {
  const panel = new DevServerPanel()
  document.body.append(panel.element)
  panel.connect()
  await vi.waitUntil(() => panel.element.querySelector('form'))
  return panel
}

function groupStates(panel: DevServerPanel): [string | null, boolean][] {
  return [...panel.element.querySelectorAll('details')].map((details) => [
    details.querySelector('summary')!.textContent,
    details.open,
  ])
}

describe('dev-server-panel', () => {
  describe('describeReadySignal', () => {
    it.each([
      ['state is unknown', undefined, true, 'Unknown', 'neutral'],
      [
        'app signalled once',
        { readyAt: 812, readyCalls: 1 },
        true,
        '812 ms',
        'success',
      ],
      [
        'app signalled three times',
        { readyAt: 812, readyCalls: 3 },
        true,
        '812 ms · 3 calls',
        'success',
      ],
      ['app has not signalled yet', {}, true, 'Waiting', 'neutral'],
      ['manifest has no ready_signal', {}, false, 'Not used', 'neutral'],
    ] as const)(
      'when %s, should say %4$j',
      (_case, state, expected, text, tone) => {
        expect(
          describeReadySignal(state && { ...idle, ...state }, expected),
        ).toEqual({ text, tone })
      },
    )
  })

  describe('describeSkipSignal', () => {
    it.each([
      ['state is unknown', undefined, 'Unknown', 'neutral'],
      ['app has not asked to skip', {}, 'Not called', 'neutral'],
      [
        'app asked to skip',
        { abortAt: 1500, abortCalls: 1 },
        'Skipped · 1500 ms',
        'warning',
      ],
    ] as const)('when %s, should say %3$j', (_case, state, text, tone) => {
      expect(describeSkipSignal(state && { ...idle, ...state })).toEqual({
        text,
        tone,
      })
    })
  })

  describe('changedFields', () => {
    it('when some values differ, should keep only those', () => {
      expect(
        changedFields(
          {
            settings: { a: '1', b: 'false' },
            metadata: { location: 'X', coordinates: [1, 2], tags: ['t'] },
          },
          {
            settings: { a: '1', b: 'true' },
            metadata: { location: 'X', coordinates: [1, 3], tags: ['t'] },
          },
        ),
      ).toEqual({ settings: { b: 'true' }, metadata: { coordinates: [1, 3] } })
    })

    it('when nothing changed, should return empty update', () => {
      const same = { settings: { a: '1' }, metadata: { location: 'X' } }

      expect(changedFields(same, structuredClone(same))).toEqual({})
    })
  })

  describe('DevServerPanel', () => {
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
      sessionStorage.clear()
      window.__screenlyDevServer = { ...idle }
      fetchMock = vi.fn((_url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          return jsonResponse({ error: 'Unknown setting: x.' }, 400)
        }
        return jsonResponse(config)
      })
      vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
      delete window.__screenlyDevServer
      document.body.innerHTML = ''
    })

    describe('connect', () => {
      it('when connected, should load config from dev server', async () => {
        await connectPanel()

        expect(fetchMock).toHaveBeenCalledWith('/__screenly/config', {
          headers: { Accept: 'application/json' },
        })
      })

      it('when config loads, should open Settings and close other groups', async () => {
        const panel = await connectPanel()

        expect(groupStates(panel)).toEqual([
          ['Settings', true],
          ['Advanced', false],
          ['Screen metadata', false],
        ])
      })

      it('when config loads, should fill form with current values', async () => {
        const panel = await connectPanel()

        expect(
          panel.element.querySelector<HTMLSelectElement>(
            'select[name="state"]',
          )!.value,
        ).toBe('all')
      })

      it('when group was opened before reload, should open it again', async () => {
        const first = await connectPanel()
        first.element.querySelectorAll('details')[1].open = true
        await vi.waitUntil(
          () =>
            sessionStorage.getItem(GROUP_STORAGE_KEY + 'Advanced') === 'true',
        )
        document.body.innerHTML = ''

        const second = await connectPanel()

        expect(groupStates(second)).toEqual([
          ['Settings', true],
          ['Advanced', true],
          ['Screen metadata', false],
        ])
      })

      it('when config loads, should not announce whole form', async () => {
        const panel = await connectPanel()

        expect(
          panel.element.querySelector('.settings')!.hasAttribute('aria-live'),
        ).toBe(false)
      })

      it('when config fails to load, should announce error', async () => {
        fetchMock.mockImplementation(() => jsonResponse({}, 500))
        const panel = new DevServerPanel()
        document.body.append(panel.element)

        panel.connect()
        await vi.waitUntil(() => panel.element.querySelector('[role="alert"]'))

        expect(panel.element.querySelector('[role="alert"]')!.textContent).toBe(
          "Couldn't load settings: Dev server returned 500",
        )
      })

      it('when network simulator is on, should check its mode', async () => {
        window.__screenlyDevServer!.network = 'offline'

        const panel = await connectPanel()

        const checked = [
          ...panel.element.querySelectorAll<HTMLInputElement>(
            'input[type="radio"]:checked',
          ),
        ].map((input) => input.value)
        expect(checked).toEqual(['offline'])
      })
    })

    describe('signals', () => {
      it('when app has not signalled ready, should show waiting', async () => {
        const panel = await connectPanel()

        expect(panel.element.querySelector('.ready-status')!.textContent).toBe(
          'Waiting',
        )
      })

      it('when app has not asked to skip, should show not called', async () => {
        const panel = await connectPanel()

        expect(panel.element.querySelector('.skip-status')!.textContent).toBe(
          'Not called',
        )
      })

      it('when app signals ready, should show time as success', async () => {
        const panel = await connectPanel()
        const ready = panel.element.querySelector<HTMLElement>('.ready-status')!

        Object.assign(window.__screenlyDevServer!, {
          readyAt: 640,
          readyCalls: 1,
        })
        window.dispatchEvent(new CustomEvent('screenly:ready'))

        expect({ text: ready.textContent, tone: ready.dataset.tone }).toEqual({
          text: '640 ms',
          tone: 'success',
        })
      })

      it('when app asks to skip, should show time as warning', async () => {
        const panel = await connectPanel()
        const skip = panel.element.querySelector<HTMLElement>('.skip-status')!

        Object.assign(window.__screenlyDevServer!, {
          abortAt: 900,
          abortCalls: 1,
        })
        window.dispatchEvent(new CustomEvent('screenly:abort'))

        expect({ text: skip.textContent, tone: skip.dataset.tone }).toEqual({
          text: 'Skipped · 900 ms',
          tone: 'warning',
        })
      })
    })

    describe('network mode', () => {
      function pick(panel: DevServerPanel, mode: string) {
        panel.element
          .querySelector<HTMLInputElement>(
            `input[name="network"][value="${mode}"]`,
          )!
          .click()
      }

      function applyButton(panel: DevServerPanel) {
        return panel.element.querySelector<HTMLButtonElement>('.network-apply')!
      }

      it('when mode is picked, should enable Apply', async () => {
        const panel = await connectPanel()

        pick(panel, 'hang')

        expect(applyButton(panel).disabled).toBe(false)
      })

      it('when mode is picked, should not store it before Apply', async () => {
        const panel = await connectPanel()

        pick(panel, 'hang')

        expect(sessionStorage.getItem(NETWORK_STORAGE_KEY)).toBeNull()
      })

      it('when current mode is picked again, should disable Apply', async () => {
        const panel = await connectPanel()

        pick(panel, 'hang')
        pick(panel, 'online')

        expect(applyButton(panel).disabled).toBe(true)
      })

      it('when Apply is pressed, should store picked mode for next page load', async () => {
        const panel = await connectPanel()
        pick(panel, 'hang')

        try {
          applyButton(panel).click()
        } catch {
          // jsdom can't reload the page
        }

        expect(sessionStorage.getItem(NETWORK_STORAGE_KEY)).toBe('hang')
      })
    })

    describe('saving', () => {
      async function saveChangedState(): Promise<DevServerPanel> {
        const panel = await connectPanel()
        panel.element.querySelector<HTMLSelectElement>(
          'select[name="state"]',
        )!.value = 'Ohio'
        panel.element.querySelector('form')!.requestSubmit()
        await vi.waitUntil(() =>
          panel.element
            .querySelector('.status')!
            .textContent!.startsWith("Couldn't"),
        )
        return panel
      }

      function submitButton(panel: DevServerPanel) {
        return panel.element.querySelector<HTMLButtonElement>(
          '[type="submit"]',
        )!
      }

      it('when setting changed, should post only that setting', async () => {
        await saveChangedState()

        expect(fetchMock).toHaveBeenLastCalledWith('/__screenly/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"settings":{"state":"Ohio"}}',
        })
      })

      it('when server refuses save, should show its error', async () => {
        const panel = await saveChangedState()

        expect(panel.element.querySelector('.status')!.textContent).toBe(
          "Couldn't save: Unknown setting: x.",
        )
      })

      it('when server refuses save, should enable Save for retry', async () => {
        const panel = await saveChangedState()

        expect(submitButton(panel).disabled).toBe(false)
      })

      it('when server refuses save, should keep focus on Save', async () => {
        const panel = await saveChangedState()

        expect(document.activeElement).toBe(submitButton(panel))
      })

      describe('when server accepts save', () => {
        let setTimeoutSpy: ReturnType<typeof vi.spyOn>
        let panel: DevServerPanel

        beforeEach(async () => {
          fetchMock.mockImplementation(() => jsonResponse(config))
          // jsdom can't reload, so keep the fallback reload from running.
          setTimeoutSpy = vi
            .spyOn(window, 'setTimeout')
            .mockImplementation(() => 0)
          panel = await connectPanel()
          panel.element.querySelector<HTMLSelectElement>(
            'select[name="state"]',
          )!.value = 'Ohio'
          panel.element.querySelector('form')!.requestSubmit()
          await vi.waitUntil(() => setTimeoutSpy.mock.calls.length > 0)
        })

        it('should say it is reloading', () => {
          expect(panel.element.querySelector('.status')!.textContent).toBe(
            'Saved to mock-data.yml. Reloading…',
          )
        })

        it('should reload after 2 seconds if dev server does not', () => {
          expect(setTimeoutSpy.mock.calls[0][1]).toBe(2000)
        })
      })

      it('when nothing changed, should say so', async () => {
        const panel = await connectPanel()

        panel.element.querySelector('form')!.requestSubmit()

        expect(panel.element.querySelector('.status')!.textContent).toBe(
          'No changes to save.',
        )
      })

      it('when nothing changed, should not post', async () => {
        const panel = await connectPanel()

        panel.element.querySelector('form')!.requestSubmit()

        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
    })

    describe('reverting', () => {
      async function revertChangedState(): Promise<DevServerPanel> {
        const panel = await connectPanel()
        panel.element.querySelector<HTMLSelectElement>(
          'select[name="state"]',
        )!.value = 'Ohio'
        const revert =
          panel.element.querySelector<HTMLButtonElement>('[type="reset"]')!
        revert.focus()
        revert.click()
        return panel
      }

      it('when Revert is pressed, should restore values', async () => {
        const panel = await revertChangedState()

        expect(
          panel.element.querySelector<HTMLSelectElement>(
            'select[name="state"]',
          )!.value,
        ).toBe('all')
      })

      it('when Revert is pressed, should keep focus on Revert', async () => {
        const panel = await revertChangedState()

        expect(document.activeElement).toBe(
          panel.element.querySelector('[type="reset"]'),
        )
      })

      it('when Revert is pressed, should say so', async () => {
        const panel = await revertChangedState()

        expect(panel.element.querySelector('.status')!.textContent).toBe(
          'Changes reverted.',
        )
      })
    })
  })
})
