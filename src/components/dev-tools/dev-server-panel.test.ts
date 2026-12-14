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
      ['the state is unknown', undefined, true, 'Unknown', 'neutral'],
      [
        'the app signalled once',
        { readyAt: 812, readyCalls: 1 },
        true,
        '812 ms',
        'success',
      ],
      [
        'the app signalled three times',
        { readyAt: 812, readyCalls: 3 },
        true,
        '812 ms · 3 calls',
        'success',
      ],
      ['the app has not signalled yet', {}, true, 'Waiting', 'neutral'],
      ['the manifest has no ready_signal', {}, false, 'Not used', 'neutral'],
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
      ['the state is unknown', undefined, 'Unknown', 'neutral'],
      ['the app has not asked to skip', {}, 'Not called', 'neutral'],
      [
        'the app asked to skip',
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

    it('when nothing changed, should return an empty update', () => {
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
      vi.unstubAllGlobals()
      delete window.__screenlyDevServer
      document.body.innerHTML = ''
    })

    describe('connect', () => {
      it('when connected, should load the config from the dev server', async () => {
        await connectPanel()

        expect(fetchMock).toHaveBeenCalledWith('/__screenly/config', {
          headers: { Accept: 'application/json' },
        })
      })

      it('when the config loads, should open Settings and close the other groups', async () => {
        const panel = await connectPanel()

        expect(groupStates(panel)).toEqual([
          ['Settings', true],
          ['Advanced', false],
          ['Screen metadata', false],
        ])
      })

      it('when the config loads, should fill the form with the current values', async () => {
        const panel = await connectPanel()

        expect(
          panel.element.querySelector<HTMLSelectElement>(
            'select[name="state"]',
          )!.value,
        ).toBe('all')
      })

      it('when a group was opened before a reload, should open it again', async () => {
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

      it('when the config loads, should not announce the whole form', async () => {
        const panel = await connectPanel()

        expect(
          panel.element.querySelector('.settings')!.hasAttribute('aria-live'),
        ).toBe(false)
      })

      it('when the config fails to load, should announce the error', async () => {
        fetchMock.mockImplementation(() => jsonResponse({}, 500))
        const panel = new DevServerPanel()
        document.body.append(panel.element)

        panel.connect()
        await vi.waitUntil(() => panel.element.querySelector('[role="alert"]'))

        expect(panel.element.querySelector('[role="alert"]')!.textContent).toBe(
          "Couldn't load settings: Dev server returned 500",
        )
      })

      it('when the network simulator is on, should check its mode', async () => {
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
      it('when the app has not signalled, should show waiting and not called', async () => {
        const panel = await connectPanel()

        expect(panel.element.querySelector('.ready-status')!.textContent).toBe(
          'Waiting',
        )
        expect(panel.element.querySelector('.skip-status')!.textContent).toBe(
          'Not called',
        )
      })

      it('when the app signals ready, should show the time', async () => {
        const panel = await connectPanel()
        const ready = panel.element.querySelector<HTMLElement>('.ready-status')!

        Object.assign(window.__screenlyDevServer!, {
          readyAt: 640,
          readyCalls: 1,
        })
        window.dispatchEvent(new CustomEvent('screenly:ready'))

        expect(ready.textContent).toBe('640 ms')
        expect(ready.dataset.tone).toBe('success')
      })

      it('when the app asks to skip, should show the time as a warning', async () => {
        const panel = await connectPanel()
        const skip = panel.element.querySelector<HTMLElement>('.skip-status')!

        Object.assign(window.__screenlyDevServer!, {
          abortAt: 900,
          abortCalls: 1,
        })
        window.dispatchEvent(new CustomEvent('screenly:abort'))

        expect(skip.textContent).toBe('Skipped · 900 ms')
        expect(skip.dataset.tone).toBe('warning')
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

      it('when a mode is picked, should enable Apply but not store it yet', async () => {
        const panel = await connectPanel()

        pick(panel, 'offline')
        pick(panel, 'hang')

        expect(applyButton(panel).disabled).toBe(false)
        expect(sessionStorage.getItem(NETWORK_STORAGE_KEY)).toBeNull()
      })

      it('when the current mode is picked again, should disable Apply', async () => {
        const panel = await connectPanel()

        pick(panel, 'hang')
        pick(panel, 'online')

        expect(applyButton(panel).disabled).toBe(true)
      })

      it('when Apply is pressed, should store the picked mode for the next page load', async () => {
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
      it('when a setting changed, should post only that setting', async () => {
        const panel = await connectPanel()
        panel.element.querySelector<HTMLSelectElement>(
          'select[name="state"]',
        )!.value = 'Ohio'

        panel.element.querySelector('form')!.requestSubmit()
        await vi.waitUntil(() => fetchMock.mock.calls.length === 2)

        const [, init] = fetchMock.mock.calls[1] as [string, RequestInit]
        expect(init.method).toBe('POST')
        expect(JSON.parse(init.body as string)).toEqual({
          settings: { state: 'Ohio' },
        })
      })

      it('when the server refuses the save, should show its error, allow a retry and keep focus on Save', async () => {
        const panel = await connectPanel()
        const status = panel.element.querySelector('.status')!
        panel.element.querySelector<HTMLSelectElement>(
          'select[name="state"]',
        )!.value = 'Ohio'

        panel.element.querySelector('form')!.requestSubmit()
        await vi.waitUntil(() => status.textContent!.startsWith("Couldn't"))

        const submit =
          panel.element.querySelector<HTMLButtonElement>('[type="submit"]')!
        expect([
          status.textContent,
          submit.disabled,
          document.activeElement === submit,
        ]).toEqual(["Couldn't save: Unknown setting: x.", false, true])
      })

      it('when nothing changed, should not post', async () => {
        const panel = await connectPanel()

        panel.element.querySelector('form')!.requestSubmit()

        expect(panel.element.querySelector('.status')!.textContent).toBe(
          'No changes to save.',
        )
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
    })

    describe('reverting', () => {
      it('when Revert is pressed, should restore the values, keep focus on Revert and say so', async () => {
        const panel = await connectPanel()
        panel.element.querySelector<HTMLSelectElement>(
          'select[name="state"]',
        )!.value = 'Ohio'
        const revert =
          panel.element.querySelector<HTMLButtonElement>('[type="reset"]')!
        revert.focus()

        revert.click()

        const form = panel.element.querySelector('form')!
        expect([
          form.querySelector<HTMLSelectElement>('select[name="state"]')!.value,
          document.activeElement === form.querySelector('[type="reset"]'),
          form.querySelector('.status')!.textContent,
        ]).toEqual(['all', true, 'Changes reverted.'])
      })
    })
  })
})
