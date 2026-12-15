import type { ScreenlyMetadata } from '../../types/index.js'

// The contract between the dev server (vite-plugins/) and the panel. The
// plugins import these types; they can't import values, as the published
// package doesn't ship src/, so they repeat the constants under a test.

export const DEV_SERVER_CONFIG_PATH = '/__screenly/config'

/** sessionStorage key the generated screenly.js reads the network mode from */
export const NETWORK_STORAGE_KEY = 'screenly-devtools:network'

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

export interface DevServerSettingOption {
  label: string
  value: string
}

export interface DevServerSettingField {
  key: string
  title: string
  type: string
  /** Editor type from `help_text.properties.type`: `select`, `boolean`, `string`, ... */
  input: string
  default_value: string
  optional: boolean
  is_global: boolean
  help_text: string
  options?: DevServerSettingOption[]
  advanced: boolean
  display_order?: number
}

export interface DevServerConfig {
  ready_signal: boolean
  settings: DevServerSettingField[]
  values: Record<string, string>
  metadata: ScreenlyMetadata
}

export type EditableMetadata = Pick<
  ScreenlyMetadata,
  'location' | 'coordinates' | 'tags' | 'screen_name' | 'hostname'
>

export interface DevServerConfigUpdate {
  settings?: Record<string, string>
  metadata?: Partial<EditableMetadata>
}
