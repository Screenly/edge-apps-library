import YAML from 'yaml'
import fs from 'fs'
import path from 'path'
import type { ScreenlyMetadata } from '../src/types/index.ts'
import type {
  DevServerConfig,
  DevServerSettingField,
  DevServerSettingOption,
} from '../src/components/dev-tools/dev-server-config.ts'
import { yamlErrorReason } from './yaml-error.ts'
import { readMockData } from './mock-data-file.ts'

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
 * Screenly passes every setting to the app as a string. Scalars are already
 * strings as typed; a missing value becomes '' and a map or list its JSON.
 */
export function toSettingString(value: unknown): string {
  if (value === undefined) return ''
  if (typeof value === 'string') return value
  return JSON.stringify(value)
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
  if (YAML.isAlias(node)) return node.resolve(doc)
  return node
}

function keepManifestValuesAsWritten(doc: YAML.Document): void {
  const settings = resolved(doc, doc.get('settings', true))
  if (!YAML.isMap(settings)) return
  for (const item of settings.items) {
    const field = resolved(doc, item.value)
    if (!YAML.isMap(field)) continue
    keepAsWritten(resolved(doc, field.get('default_value', true)))
    const helpText = resolved(doc, field.get('help_text', true))
    if (!YAML.isMap(helpText)) continue
    const properties = resolved(doc, helpText.get('properties', true))
    if (!YAML.isMap(properties)) continue
    const options = resolved(doc, properties.get('options', true))
    if (!YAML.isSeq(options)) continue
    for (const item of options.items) {
      const option = resolved(doc, item)
      if (!YAML.isMap(option)) continue
      keepAsWritten(resolved(doc, option.get('label', true)))
      keepAsWritten(resolved(doc, option.get('value', true)))
    }
  }
}

export function parseManifest(source: string): Record<string, unknown> | null {
  const doc = YAML.parseDocument(source)
  if (doc.errors.length > 0) throw doc.errors[0]
  keepManifestValuesAsWritten(doc)
  const manifest: unknown = doc.toJS()
  if (!isPlainObject(manifest)) return null
  return manifest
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
    console.warn(`Failed to parse screenly.yml: ${yamlErrorReason(error)}.`)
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

export function isCoordinates(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    Math.abs(value[0]) <= 90 &&
    Math.abs(value[1]) <= 180
  )
}

export function isTagList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((tag) => typeof tag === 'string')
}

function toNumber(part: unknown): unknown {
  if (typeof part !== 'string' || part.trim() === '') return part
  return Number(part)
}

// The CLI writes coordinates as quoted strings; a device gives numbers.
function toCoordinates(value: unknown): [number, number] | undefined {
  if (!Array.isArray(value)) return undefined
  const numbers = value.map(toNumber)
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
  if (!isTagList(value)) {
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
  if (field.type === 'secret') input = 'secret'

  let title = key
  if (typeof field.title === 'string') title = field.title
  let summary = ''
  if (typeof description === 'string') summary = description.trim()

  const described: DevServerSettingField = {
    key,
    title,
    type: field.type,
    input,
    default_value: toSettingString(field.default_value),
    optional: field.optional === true,
    is_global: field.is_global === true,
    help_text: summary,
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
