import YAML from 'yaml'
import fs from 'fs'
import path from 'path'
import type { ScreenlyMetadata } from '../src/types/index.ts'
import type {
  DevServerConfig,
  DevServerSettingField,
  DevServerSettingOption,
} from '../src/components/dev-tools/dev-server-config.ts'

type ScreenlyManifestField = {
  type: string
  default_value?: unknown
  title?: string
  optional?: boolean
  is_global?: boolean
  help_text?: string | Record<string, unknown>
}

export type BaseScreenlyMockData = {
  metadata: ScreenlyMetadata
  settings: Record<string, string>
  cors_proxy_url: string
}

export const defaultScreenlyConfig: BaseScreenlyMockData = {
  metadata: {
    coordinates: [37.3861, -122.0839] as [number, number],
    hostname: 'dev-hostname',
    screen_name: 'Development Server',
    hardware: 'x86',
    location: 'Development Environment',
    screenly_version: 'development-server',
    tags: ['Development'],
  },
  settings: {
    enable_analytics: 'true',
    tag_manager_id: '',
    theme: 'light',
    screenly_color_accent: '#972EFF',
    screenly_color_light: '#ADAFBE',
    screenly_color_dark: '#454BD2',
  },
  cors_proxy_url: 'http://127.0.0.1:8080',
}

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Screenly passes every setting to the app as a string. YAML turns a blank
 * value (`county:`) into null and `false` into a boolean, so coerce them.
 */
export function toSettingString(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * Keep a scalar as it was typed: YAML would read `02134` as 2134 and
 * `1.10` as 1.1, but a device passes the setting through untouched.
 */
function keepAsWritten(node: unknown): void {
  if (!YAML.isScalar(node) || typeof node.value === 'string') return
  if (node.value === null) {
    node.value = ''
    return
  }
  node.value = node.source ?? String(node.value)
}

// `a: *z` points at a node that may sit outside settings; keep that one too.
function resolved(doc: YAML.Document, node: unknown): unknown {
  return YAML.isAlias(node) ? node.resolve(doc) : node
}

function keepMapValuesAsWritten(doc: YAML.Document, node: unknown): void {
  if (!YAML.isMap(node)) return
  for (const item of node.items) keepAsWritten(resolved(doc, item.value))
}

function keepManifestValuesAsWritten(doc: YAML.Document): void {
  const settings = doc.get('settings', true)
  if (!YAML.isMap(settings)) return
  for (const { value: field } of settings.items) {
    if (!YAML.isMap(field)) continue
    keepAsWritten(resolved(doc, field.get('default_value', true)))
    const helpText = field.get('help_text', true)
    if (!YAML.isMap(helpText)) continue
    const options = helpText.getIn(['properties', 'options'], true)
    if (!YAML.isSeq(options)) continue
    for (const option of options.items) {
      if (!YAML.isMap(option)) continue
      keepAsWritten(option.get('label', true))
      keepAsWritten(option.get('value', true))
    }
  }
}

function keepMockValuesAsWritten(doc: YAML.Document): void {
  keepMapValuesAsWritten(doc, resolved(doc, doc.get('settings', true)))
  const metadata = resolved(doc, doc.get('metadata', true))
  keepMapValuesAsWritten(doc, metadata)
  // Tags are strings on a device, so `001` stays '001'. Coordinates stay numbers.
  if (!YAML.isMap(metadata)) return
  const tags = resolved(doc, metadata.get('tags', true))
  if (!YAML.isSeq(tags)) return
  for (const tag of tags.items) keepAsWritten(resolved(doc, tag))
}

function parseYaml(
  source: string,
  keepValuesAsWritten: (doc: YAML.Document) => void,
): unknown {
  const doc = YAML.parseDocument(source)
  if (doc.errors.length > 0) throw doc.errors[0]
  keepValuesAsWritten(doc)
  return doc.toJS()
}

export function parseManifest(source: string): Record<string, unknown> | null {
  const manifest = parseYaml(source, keepManifestValuesAsWritten)
  return isPlainObject(manifest) ? manifest : null
}

export function readManifest(rootDir: string): Record<string, unknown> | null {
  const manifestPath = path.resolve(rootDir, 'screenly.yml')
  if (!fs.existsSync(manifestPath)) {
    console.warn(`screenly.yml not found at ${manifestPath}.`)
    return null
  }
  try {
    return parseManifest(fs.readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.warn(`Failed to parse screenly.yml: ${message}.`)
    return null
  }
}

function manifestEntries(
  manifest: Record<string, unknown> | null,
): [string, ScreenlyManifestField][] {
  const settings = manifest?.settings
  if (!isPlainObject(settings)) return []
  return (
    Object.entries(settings) as [string, ScreenlyManifestField | null][]
  ).filter(
    (entry): entry is [string, ScreenlyManifestField] =>
      !!entry[1] && (entry[1].type === 'string' || entry[1].type === 'secret'),
  )
}

export function generateMockData(
  rootDir: string,
  previousConfig: BaseScreenlyMockData = defaultScreenlyConfig,
): BaseScreenlyMockData {
  const manifest = readManifest(rootDir)
  if (!manifest) {
    console.warn('Using the previous config.')
    return previousConfig
  }

  const screenlyConfig: BaseScreenlyMockData = structuredClone(
    defaultScreenlyConfig,
  )

  for (const [key, field] of manifestEntries(manifest)) {
    screenlyConfig.settings[key] = toSettingString(field.default_value)
  }

  applyMockDataOverrides(path.resolve(rootDir, 'mock-data.yml'), screenlyConfig)

  return screenlyConfig
}

function readMockData(mockDataPath: string): Record<string, unknown> | null {
  if (!fs.existsSync(mockDataPath)) return null

  let parsedMockData: unknown
  try {
    parsedMockData = parseYaml(
      fs.readFileSync(mockDataPath, 'utf8'),
      keepMockValuesAsWritten,
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    console.warn(
      `Failed to parse mock-data.yml: ${message}. Keeping config without mock-data overrides.`,
    )
    return null
  }

  return isPlainObject(parsedMockData) ? parsedMockData : null
}

export function isCoordinates(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    Math.abs(value[0]) <= 90 &&
    Math.abs(value[1]) <= 180
  )
}

// The CLI writes coordinates as quoted strings; a device gives numbers.
function toCoordinates(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value)) return undefined
  const numbers = value.map((part) =>
    typeof part === 'string' && part.trim() !== '' ? Number(part) : part,
  )
  if (!isCoordinates(numbers)) return undefined
  return numbers
}

function applyCoordinates(
  value: unknown,
  screenlyConfig: BaseScreenlyMockData,
): void {
  if (value === undefined) return
  const coordinates = toCoordinates(value)
  if (!coordinates) {
    console.warn(
      'Ignoring metadata.coordinates in mock-data.yml: expected [latitude, longitude].',
    )
    return
  }
  screenlyConfig.metadata.coordinates = coordinates
}

function applyTags(value: unknown, screenlyConfig: BaseScreenlyMockData): void {
  if (value === undefined) return
  if (!Array.isArray(value) || !value.every((tag) => typeof tag === 'string')) {
    console.warn(
      'Ignoring metadata.tags in mock-data.yml: expected a list of strings.',
    )
    return
  }
  screenlyConfig.metadata.tags = value
}

function applyMockDataOverrides(
  mockDataPath: string,
  screenlyConfig: BaseScreenlyMockData,
): void {
  const mockData = readMockData(mockDataPath)
  if (!mockData) return

  const { metadata, settings, cors_proxy_url } = mockData

  if (isPlainObject(metadata)) {
    const { coordinates, tags, ...rest } = metadata
    Object.assign(screenlyConfig.metadata, rest)
    applyCoordinates(coordinates, screenlyConfig)
    applyTags(tags, screenlyConfig)
  }
  if (isPlainObject(settings)) {
    for (const [key, value] of Object.entries(settings)) {
      screenlyConfig.settings[key] = toSettingString(value)
    }
  }
  if (typeof cors_proxy_url === 'string' && cors_proxy_url.length > 0) {
    screenlyConfig.cors_proxy_url = cors_proxy_url
  }
}

function describeOptions(
  options: unknown,
): DevServerSettingOption[] | undefined {
  if (!Array.isArray(options)) return undefined
  return options.filter(isPlainObject).map((option) => ({
    label: toSettingString(option.label ?? option.value),
    value: toSettingString(option.value),
  }))
}

function describeField(
  key: string,
  field: ScreenlyManifestField,
): DevServerSettingField {
  const helpText = field.help_text
  let properties: Record<string, unknown> = {}
  if (isPlainObject(helpText) && isPlainObject(helpText.properties)) {
    properties = helpText.properties
  }
  let description = properties.help_text
  if (typeof helpText === 'string') description = helpText
  let input = 'string'
  if (typeof properties.type === 'string') input = properties.type
  // A secret stays masked whatever editor help_text asks for.
  if (field.type === 'secret') input = 'secret'

  const described: DevServerSettingField = {
    key,
    title: typeof field.title === 'string' ? field.title : key,
    type: field.type,
    input,
    default_value: toSettingString(field.default_value),
    optional: field.optional === true,
    is_global: field.is_global === true,
    help_text: typeof description === 'string' ? description.trim() : '',
    advanced: properties.advanced === true,
  }
  const options = describeOptions(properties.options)
  if (options) described.options = options
  if (typeof properties.display_order === 'number') {
    described.display_order = properties.display_order
  }
  return described
}

export function describeManifestSettings(
  manifest: Record<string, unknown> | null,
): DevServerSettingField[] {
  return manifestEntries(manifest).map(([key, field]) =>
    describeField(key, field),
  )
}

export function buildDevServerConfig(
  rootDir: string,
  config: BaseScreenlyMockData,
): DevServerConfig {
  const manifest = readManifest(rootDir)
  return {
    ready_signal: manifest?.ready_signal === true,
    settings: describeManifestSettings(manifest),
    values: { ...config.settings },
    metadata: structuredClone(config.metadata),
  }
}
