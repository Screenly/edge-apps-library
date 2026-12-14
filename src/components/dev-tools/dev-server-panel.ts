import {
  createMetadataRows,
  createSettingRows,
  fetchDevServerConfig,
  groupSettingFields,
  readMetadataValues,
  readSettingValues,
  saveDevServerConfig,
  type DevServerConfig,
  type DevServerConfigUpdate,
} from './settings-form.js'
import { readSession, writeSession } from './session.js'
import { devServerPanelStyles } from './dev-server-panel.styles.js'

export type NetworkMode = 'online' | 'offline' | 'hang'

export interface ScreenlyDevServerState {
  /** ms after navigation start of the first `signalReadyForRendering()` call */
  readyAt: number | null
  readyCalls: number
  /** ms after navigation start of the first `signalAbort()` call */
  abortAt: number | null
  abortCalls: number
  network: NetworkMode
}

declare global {
  interface Window {
    __screenlyDevServer?: ScreenlyDevServerState
  }
}

export const NETWORK_STORAGE_KEY = 'screenly-devtools:network'
const RELOAD_FALLBACK_MS = 2000

export type SignalTone = 'success' | 'warning' | 'neutral'
export type SignalStatus = { text: string; tone: SignalTone }

function timing(at: number, calls: number): string {
  return calls > 1 ? `${at} ms · ${calls} calls` : `${at} ms`
}

export function describeReadySignal(
  state: ScreenlyDevServerState | undefined,
  expected: boolean | null,
): SignalStatus {
  if (!state) return { text: 'Unknown', tone: 'neutral' }
  if (state.readyAt !== null) {
    return { text: timing(state.readyAt, state.readyCalls), tone: 'success' }
  }
  if (expected === false) return { text: 'Not used', tone: 'neutral' }
  return { text: 'Waiting', tone: 'neutral' }
}

export function describeSkipSignal(
  state: ScreenlyDevServerState | undefined,
): SignalStatus {
  if (!state) return { text: 'Unknown', tone: 'neutral' }
  if (state.abortAt !== null) {
    return {
      text: `Skipped · ${timing(state.abortAt, state.abortCalls)}`,
      tone: 'warning',
    }
  }
  return { text: 'Not called', tone: 'neutral' }
}

function segmented(
  name: string,
  legend: string,
  options: [string, string][],
  help: string,
): string {
  return `
    <fieldset aria-describedby="devtools-${name}-help">
      <legend>${legend}</legend>
      <div class="segmented">
        ${options
          .map(
            ([value, label]) =>
              `<label><input type="radio" name="${name}" value="${value}"><span>${label}</span></label>`,
          )
          .join('')}
      </div>
      <p class="help" id="devtools-${name}-help">${help}</p>
    </fieldset>
  `
}

const SECTION_HTML = `
  <div class="signals">
    <div class="signal">
      <span>Ready signal</span>
      <span class="pill ready-status"></span>
    </div>
    <div class="signal">
      <span>Skip signal</span>
      <span class="pill skip-status"></span>
    </div>
  </div>
  ${segmented(
    'network',
    'Network',
    [
      ['online', 'Online'],
      ['offline', 'Offline'],
      ['hang', 'Hang'],
    ],
    'Offline rejects cross-origin fetch calls. Hang keeps them pending until they are aborted. Reloads the page.',
  )}
  <div class="settings" aria-live="polite"><p class="help">Loading settings…</p></div>
`

export class DevServerPanel {
  readonly element: HTMLDivElement
  private readyStatus: HTMLElement
  private skipStatus: HTMLElement
  private settingsHost: HTMLElement
  private config: DevServerConfig | null = null
  private initial: DevServerConfigUpdate | null = null
  private loading = false
  private onSignal = () => this.renderSignals()

  constructor(private onNetworkChange: (network: NetworkMode) => void) {
    this.element = document.createElement('div')
    this.element.className = 'dev-server'
    this.element.innerHTML = SECTION_HTML
    const style = document.createElement('style')
    style.textContent = devServerPanelStyles
    this.element.prepend(style)
    this.readyStatus = this.element.querySelector('.ready-status')!
    this.skipStatus = this.element.querySelector('.skip-status')!
    this.settingsHost = this.element.querySelector('.settings')!

    this.element.addEventListener('change', (event) => {
      const input = event.target as HTMLInputElement
      if (input.type !== 'radio' || input.name !== 'network') return
      writeSession(
        NETWORK_STORAGE_KEY,
        input.value === 'online' ? null : input.value,
      )
      window.location.reload()
    })
  }

  connect() {
    for (const type of ['screenly:ready', 'screenly:abort']) {
      window.removeEventListener(type, this.onSignal)
      window.addEventListener(type, this.onSignal)
    }
    const state = window.__screenlyDevServer
    const network = state?.network ?? 'online'
    this.check('network', network)
    this.onNetworkChange(network)
    this.renderSignals()
    void this.load()
  }

  disconnect() {
    window.removeEventListener('screenly:ready', this.onSignal)
    window.removeEventListener('screenly:abort', this.onSignal)
  }

  private check(name: string, value: string) {
    const input = this.element.querySelector<HTMLInputElement>(
      `input[name="${name}"][value="${value}"]`,
    )
    if (input) input.checked = true
  }

  private async load() {
    if (this.config || this.loading) return
    this.loading = true
    try {
      this.config = await fetchDevServerConfig()
      this.renderSignals()
      this.renderSettings()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.settingsHost.textContent = `Couldn't load settings: ${message}`
      this.settingsHost.classList.add('status--error')
    } finally {
      this.loading = false
    }
  }

  private renderSignals() {
    const state = window.__screenlyDevServer
    const show = (element: HTMLElement, status: SignalStatus) => {
      element.textContent = status.text
      element.dataset.tone = status.tone
    }
    show(
      this.readyStatus,
      describeReadySignal(state, this.config?.ready_signal ?? null),
    )
    show(this.skipStatus, describeSkipSignal(state))
  }

  private renderSettings() {
    const config = this.config
    if (!config) return

    const { basic, advanced } = groupSettingFields(config.settings)
    const form = document.createElement('form')

    if (basic.length > 0) {
      form.append(group('Settings', createSettingRows(basic, config.values)))
    }
    if (advanced.length > 0) {
      form.append(
        group('Advanced', createSettingRows(advanced, config.values), false),
      )
    }
    form.append(
      group('Screen metadata', createMetadataRows(config.metadata), false),
    )

    const actions = document.createElement('div')
    actions.className = 'actions'
    actions.innerHTML = `
      <button type="submit" class="primary">Save and reload</button>
      <button type="reset">Revert</button>
      <p class="status" role="status"></p>
    `
    form.append(actions)

    form.addEventListener('reset', (event) => {
      event.preventDefault()
      this.renderSettings()
    })
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      void this.save(form, actions.querySelector('.status')!)
    })

    this.settingsHost.classList.remove('status--error')
    this.settingsHost.replaceChildren(form)
    this.initial = readForm(form)
  }

  private async save(form: HTMLFormElement, status: HTMLElement) {
    if (!form.reportValidity()) return

    const update = changedFields(this.initial ?? {}, readForm(form))
    status.classList.remove('status--error')
    if (!update.settings && !update.metadata) {
      status.textContent = 'No changes to save.'
      return
    }

    const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!
    submit.disabled = true
    status.textContent = 'Saving…'

    try {
      await saveDevServerConfig(update)
      status.textContent = 'Saved to mock-data.yml. Reloading…'
      // Fallback for when the dev server's reload websocket isn't connected
      window.setTimeout(() => window.location.reload(), RELOAD_FALLBACK_MS)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      status.textContent = `Couldn't save: ${message}`
      status.classList.add('status--error')
      submit.disabled = false
    }
  }
}

function readForm(form: HTMLFormElement): DevServerConfigUpdate {
  return {
    settings: readSettingValues(form),
    metadata: readMetadataValues(form),
  }
}

function changedEntries<T extends object>(
  before: T | undefined,
  after: T | undefined,
): Partial<T> | undefined {
  const changed = Object.entries(after ?? {}).filter(
    ([key, value]) =>
      JSON.stringify(value) !==
      JSON.stringify((before as Record<string, unknown> | undefined)?.[key]),
  )
  return changed.length > 0
    ? (Object.fromEntries(changed) as Partial<T>)
    : undefined
}

/**
 * Only fields the user changed, compared with the form as first rendered, so
 * `mock-data.yml` keeps only real overrides and later manifest defaults apply.
 */
export function changedFields(
  before: DevServerConfigUpdate,
  after: DevServerConfigUpdate,
): DevServerConfigUpdate {
  const update: DevServerConfigUpdate = {}
  const settings = changedEntries(before.settings, after.settings)
  const metadata = changedEntries(before.metadata, after.metadata)
  if (settings) update.settings = settings as Record<string, string>
  if (metadata) update.metadata = metadata
  return update
}

export const GROUP_STORAGE_KEY = 'screenly-devtools:group:'

// Each group remembers whether it's open for the tab, so a save keeps it open.
function group(title: string, rows: HTMLElement[], open = true) {
  const key = GROUP_STORAGE_KEY + title
  const stored = readSession(key)
  const details = document.createElement('details')
  details.open = stored === null ? open : stored === 'true'
  details.addEventListener('toggle', () => {
    writeSession(key, String(details.open))
  })
  const summary = document.createElement('summary')
  summary.className = 'section-title'
  summary.textContent = title
  details.append(summary, ...rows)
  return details
}
