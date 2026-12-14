import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import YAML from 'yaml'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  buildDevServerConfig,
  defaultScreenlyConfig,
  describeManifestSettings,
  generateMockData,
  toSettingString,
} from './screenly-config.ts'

const MANIFEST = `
syntax: manifest_v1
ready_signal: true
settings:
  state:
    type: string
    default_value: all
    title: State
    optional: true
    help_text:
      schema_version: 1
      properties:
        type: select
        display_order: 2
        help_text: Pick a state.
        options:
          - label: Everywhere
            value: all
          - label: Ohio
            value: Ohio
  display_errors:
    type: string
    default_value: 'false'
    title: Display Errors
    optional: true
    help_text:
      schema_version: 1
      properties:
        type: boolean
        advanced: true
        display_order: 1
        help_text: Show errors on screen.
  county:
    type: string
    default_value: ''
    title: County
    optional: true
    help_text: Leave blank for the whole state.
  api_key:
    type: secret
    title: API key
    optional: false
    is_global: true
    help_text: Secret key.
  legacy:
    type: other
    title: Ignored
`

describe('toSettingString', () => {
  test('turns blank YAML values into empty strings', () => {
    expect(toSettingString(null)).toBe('')
    expect(toSettingString(undefined)).toBe('')
  })

  test('stringifies YAML booleans and numbers', () => {
    expect(toSettingString(false)).toBe('false')
    expect(toSettingString(42)).toBe('42')
    expect(toSettingString('kept')).toBe('kept')
  })
})

describe('describeManifestSettings', () => {
  const fields = describeManifestSettings(YAML.parse(MANIFEST))

  test('returns no fields without a manifest', () => {
    expect(describeManifestSettings(null)).toEqual([])
  })

  test('lists string and secret settings only', () => {
    expect(fields.map((field) => field.key)).toEqual([
      'state',
      'display_errors',
      'county',
      'api_key',
    ])
  })

  test('reads select options and display order from help_text.properties', () => {
    expect(fields[0]).toMatchObject({
      key: 'state',
      title: 'State',
      input: 'select',
      default_value: 'all',
      help_text: 'Pick a state.',
      display_order: 2,
      advanced: false,
      options: [
        { label: 'Everywhere', value: 'all' },
        { label: 'Ohio', value: 'Ohio' },
      ],
    })
  })

  test('marks boolean and advanced settings', () => {
    expect(fields[1]).toMatchObject({ input: 'boolean', advanced: true })
  })

  test('falls back to the manifest type when help_text is a string', () => {
    expect(fields[2]).toMatchObject({
      input: 'string',
      help_text: 'Leave blank for the whole state.',
    })
    expect(fields[3]).toMatchObject({
      type: 'secret',
      input: 'secret',
      is_global: true,
      optional: false,
    })
  })
})

describe('generateMockData', () => {
  let rootDir: string

  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-app-'))
    fs.writeFileSync(path.join(rootDir, 'screenly.yml'), MANIFEST)
  })

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true })
  })

  test('uses manifest defaults when there is no mock-data.yml', () => {
    const config = generateMockData(rootDir)
    expect(config.settings).toMatchObject({
      state: 'all',
      display_errors: 'false',
      county: '',
      api_key: '',
    })
    expect(config.settings).not.toHaveProperty('legacy')
  })

  test('passes blank and boolean mock values to the app as strings', () => {
    fs.writeFileSync(
      path.join(rootDir, 'mock-data.yml'),
      'settings:\n  state: Ohio\n  county:\n  display_errors: true\n',
    )
    const config = generateMockData(rootDir)
    expect(config.settings.state).toBe('Ohio')
    expect(config.settings.county).toBe('')
    expect(config.settings.display_errors).toBe('true')
  })

  test('passes setting values exactly as typed in mock-data.yml', () => {
    fs.writeFileSync(
      path.join(rootDir, 'mock-data.yml'),
      [
        'settings:',
        '  postal_code: 02134',
        '  version: 1.10',
        '  id: 12345678901234567890',
        '  color: 0x1F',
        '  none: ~',
        '',
      ].join('\n'),
    )
    const { settings } = generateMockData(rootDir)
    expect(settings.postal_code).toBe('02134')
    expect(settings.version).toBe('1.10')
    expect(settings.id).toBe('12345678901234567890')
    expect(settings.color).toBe('0x1F')
    expect(settings.none).toBe('')
  })

  test('passes manifest defaults and options exactly as typed', () => {
    fs.writeFileSync(
      path.join(rootDir, 'screenly.yml'),
      [
        'settings:',
        '  postal_code:',
        '    type: string',
        '    default_value: 02134',
        '    help_text:',
        '      properties:',
        '        type: select',
        '        options:',
        '          - label: 1.10',
        '            value: 007',
        '',
      ].join('\n'),
    )
    expect(generateMockData(rootDir).settings.postal_code).toBe('02134')
    const [field] = buildDevServerConfig(
      rootDir,
      defaultScreenlyConfig,
    ).settings
    expect(field.default_value).toBe('02134')
    expect(field.options).toEqual([{ label: '1.10', value: '007' }])
  })

  test('reads quoted coordinates as numbers, like a device', () => {
    fs.writeFileSync(
      path.join(rootDir, 'mock-data.yml'),
      "metadata:\n  coordinates:\n    - '37.3861'\n    - '-122.0839'\n",
    )
    expect(generateMockData(rootDir).metadata.coordinates).toEqual([
      37.3861, -122.0839,
    ])
  })

  test.each([
    ['latitude out of range', '[91, 0]'],
    ['longitude out of range', '[0, 181]'],
    ['too few values', '[1]'],
    ['text', '[north, west]'],
  ])(
    'when coordinates are invalid (%s), should keep the default coordinates',
    (_case, coordinates) => {
      fs.writeFileSync(
        path.join(rootDir, 'mock-data.yml'),
        `metadata:\n  coordinates: ${coordinates}\n`,
      )
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(generateMockData(rootDir).metadata.coordinates).toEqual(
        defaultScreenlyConfig.metadata.coordinates,
      )
      expect(warn).toHaveBeenCalledWith(
        'Ignoring metadata.coordinates in mock-data.yml: expected [latitude, longitude].',
      )
      warn.mockRestore()
    },
  )

  test('builds the dev tools config with fields, values and metadata', () => {
    fs.writeFileSync(
      path.join(rootDir, 'mock-data.yml'),
      'metadata:\n  location: Columbus\n',
    )
    const config = buildDevServerConfig(rootDir, generateMockData(rootDir))
    expect(config.ready_signal).toBe(true)
    expect(config.settings).toHaveLength(4)
    expect(config.values.state).toBe('all')
    expect(config.metadata.location).toBe('Columbus')
  })
})
