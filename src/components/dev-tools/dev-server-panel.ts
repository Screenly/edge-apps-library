import {
  createMetadataRows,
  createSettingRows,
  fetchDevServerConfig,
  groupSettingFields,
  readMetadataValues,
  readSettingValues,
  saveDevServerConfig,
} from './settings-form.js'
import {
  NETWORK_STORAGE_KEY,
  type DevServerConfig,
  type DevServerConfigUpdate,
  type ScreenlyDevServerState,
} from './dev-server-config.js'
import { readSession, writeSession } from './session.js'
import { devServerPanelStyles } from './dev-server-panel.styles.js'

const RELOAD_FALLBACK_MS = 2000
export const GROUP_STORAGE_KEY = 'screenly-devtools:group:'

export type SignalTone = 'success' | 'warning' | 'neutral'
export type SignalStatus = { text: string; tone: SignalTone }

function timing(at: number, calls: number): string {
  if (calls <= 1) return `${at} ms`
  return `${at} ms · ${calls} calls`
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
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

export function currentNetwork(): string {
  return window.__screenlyDevServer?.network ?? 'online'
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
  <fieldset aria-describedby="devtools-network-help">
    <legend>Network</legend>
    <div class="network">
      <div class="segmented">
        <label><input type="radio" name="network" value="online"><span>Online</span></label>
        <label><input type="radio" name="network" value="offline"><span>Offline</span></label>
        <label><input type="radio" name="network" value="hang"><span>Hang</span></label>
      </div>
      <button type="button" class="network-apply" disabled>Apply</button>
    </div>
    <p class="help" id="devtools-network-help">Offline rejects cross-origin fetch calls. Hang keeps them pending until they are aborted. Apply reloads the page.</p>
  </fieldset>
  <div class="settings"><p class="help" role="status">Loading settings…</p></div>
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

  constructor() {
    this.element = document.createElement('div')
    this.element.className = 'dev-server'
    this.element.innerHTML = SECTION_HTML
    const style = document.createElement('style')
    style.textContent = devServerPanelStyles
    this.element.prepend(style)
    this.readyStatus = this.element.querySelector('.ready-status')!
    this.skipStatus = this.element.querySelector('.skip-status')!
    this.settingsHost = this.element.querySelector('.settings')!

    // Arrow keys check each radio in turn, so picking a mode only selects it;
    // Apply reloads the page into it.
    const apply =
      this.element.querySelector<HTMLButtonElement>('.network-apply')!
    this.element.addEventListener('change', (event) => {
      const input = event.target as HTMLInputElement
      if (input.type !== 'radio' || input.name !== 'network') return
      apply.disabled = input.value === currentNetwork()
    })
    apply.addEventListener('click', () => {
      const picked = this.element.querySelector<HTMLInputElement>(
        'input[name="network"]:checked',
      )
      if (!picked) return
      let stored: string | null = picked.value
      if (stored === 'online') stored = null
      writeSession(NETWORK_STORAGE_KEY, stored)
      window.location.reload()
    })
  }

  connect() {
    for (const type of ['screenly:ready', 'screenly:abort']) {
      window.removeEventListener(type, this.onSignal)
      window.addEventListener(type, this.onSignal)
    }
    const input = this.element.querySelector<HTMLInputElement>(
      `input[name="network"][value="${currentNetwork()}"]`,
    )
    if (input) input.checked = true
    this.element.querySelector<HTMLButtonElement>('.network-apply')!.disabled =
      true
    this.renderSignals()
    void this.load()
  }

  disconnect() {
    window.removeEventListener('screenly:ready', this.onSignal)
    window.removeEventListener('screenly:abort', this.onSignal)
  }

  private async load() {
    if (this.config || this.loading) return
    this.loading = true
    try {
      this.config = await fetchDevServerConfig()
      this.renderSignals()
      this.renderSettings()
    } catch (error) {
      const message = errorMessage(error)
      const alert = document.createElement('p')
      alert.setAttribute('role', 'alert')
      alert.textContent = `Couldn't load settings: ${message}`
      this.settingsHost.replaceChildren(alert)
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
      // The old form, and the focused Revert button, are gone: move focus to
      // the new button and say what happened.
      const reverted = this.settingsHost.querySelector('form')!
      reverted.querySelector<HTMLButtonElement>('[type="reset"]')!.focus()
      reverted.querySelector('.status')!.textContent = 'Changes reverted.'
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
      const message = errorMessage(error)
      status.textContent = `Couldn't save: ${message}`
      status.classList.add('status--error')
      submit.disabled = false
      // Disabling the focused button dropped focus to the page; put it back.
      submit.focus()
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
  if (changed.length === 0) return undefined
  return Object.fromEntries(changed) as Partial<T>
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

function group(title: string, rows: HTMLElement[], open = true) {
  const key = GROUP_STORAGE_KEY + title
  const stored = readSession(key)
  const details = document.createElement('details')
  details.open = open
  if (stored !== null) details.open = stored === 'true'
  details.addEventListener('toggle', () => {
    writeSession(key, String(details.open))
  })
  const summary = document.createElement('summary')
  summary.className = 'section-title'
  summary.textContent = title
  details.append(summary, ...rows)
  return details
}
