import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  buildDevServerConfig,
  defaultScreenlyConfig,
  describeManifestSettings,
  generateMockData,
  parseManifest,
  toSettingString,
  type BaseScreenlyMockData,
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

function writeMockData(rootDir: string, lines: string[]) {
  fs.writeFileSync(path.join(rootDir, 'mock-data.yml'), lines.join('\n') + '\n')
}

const DEFAULT_SETTINGS = {
  enable_analytics: 'true',
  tag_manager_id: '',
  theme: 'light',
  screenly_color_accent: '#972EFF',
  screenly_color_light: '#ADAFBE',
  screenly_color_dark: '#454BD2',
}

const DEFAULT_METADATA = {
  coordinates: [37.3861, -122.0839],
  hostname: 'dev-hostname',
  screen_name: 'Development Server',
  hardware: 'x86',
  location: 'Development Environment',
  screenly_version: 'development-server',
  tags: ['Development'],
}

describe('screenly-config', () => {
  describe('toSettingString', () => {
    it.each([
      [undefined, ''],
      ['kept', 'kept'],
      [{ floor: '1' }, '{"floor":"1"}'],
      [['a', 'b'], '["a","b"]'],
    ])('when value is %j, should return %j', (value, expected) => {
      expect(toSettingString(value)).toBe(expected)
    })
  })

  describe('describeManifestSettings', () => {
    const fields = describeManifestSettings(parseManifest(MANIFEST))

    it('when there is no manifest, should return no fields', () => {
      expect(describeManifestSettings(null)).toEqual([])
    })

    it('when manifest has other setting types, should list only string and secret settings', () => {
      expect(fields.map((field) => field.key)).toEqual([
        'state',
        'display_errors',
        'county',
        'api_key',
      ])
    })

    it('when help_text has properties, should read select options and display order', () => {
      expect(fields[0]).toEqual({
        key: 'state',
        title: 'State',
        type: 'string',
        input: 'select',
        default_value: 'all',
        optional: true,
        is_global: false,
        help_text: 'Pick a state.',
        advanced: false,
        display_order: 2,
        options: [
          { label: 'Everywhere', value: 'all' },
          { label: 'Ohio', value: 'Ohio' },
        ],
      })
    })

    it('when setting is boolean marked advanced, should say so', () => {
      expect(fields[1]).toEqual({
        key: 'display_errors',
        title: 'Display Errors',
        type: 'string',
        input: 'boolean',
        default_value: 'false',
        optional: true,
        is_global: false,
        help_text: 'Show errors on screen.',
        advanced: true,
        display_order: 1,
      })
    })

    it('when help_text is string, should use it and fall back to manifest type', () => {
      expect(fields[2]).toEqual({
        key: 'county',
        title: 'County',
        type: 'string',
        input: 'string',
        default_value: '',
        optional: true,
        is_global: false,
        help_text: 'Leave blank for the whole state.',
        advanced: false,
      })
    })

    it('when setting is global secret, should mark it', () => {
      expect(fields[3]).toEqual({
        key: 'api_key',
        title: 'API key',
        type: 'secret',
        input: 'secret',
        default_value: '',
        optional: false,
        is_global: true,
        help_text: 'Secret key.',
        advanced: false,
      })
    })

    it.each(['select', 'boolean', 'string'])(
      'when secret asks for %s editor, should keep secret editor',
      (editor) => {
        const [field] = describeManifestSettings(
          parseManifest(
            `settings:\n  api_key:\n    type: secret\n    help_text:\n      properties:\n        type: ${editor}\n`,
          ),
        )

        expect(field.input).toBe('secret')
      },
    )
  })

  describe('generateMockData', () => {
    let rootDir: string

    beforeEach(() => {
      rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-app-'))
      fs.writeFileSync(path.join(rootDir, 'screenly.yml'), MANIFEST)
    })

    afterEach(() => {
      vi.restoreAllMocks()
      fs.rmSync(rootDir, { recursive: true, force: true })
    })

    it('when there is no mock-data.yml, should use manifest defaults', () => {
      expect(generateMockData(rootDir).settings).toEqual({
        ...DEFAULT_SETTINGS,
        state: 'all',
        display_errors: 'false',
        county: '',
        api_key: '',
      })
    })

    it.each([
      ['blank', '', ''],
      ['boolean', 'true', 'true'],
    ])(
      'when mock value is %s, should pass it as string',
      (_case, typed, expected) => {
        writeMockData(rootDir, ['settings:', `  county: ${typed}`])

        expect(generateMockData(rootDir).settings.county).toBe(expected)
      },
    )

    it.each([
      ['leading zero', '02134', '02134'],
      ['trailing zero', '1.10', '1.10'],
      ['20-digit id', '12345678901234567890', '12345678901234567890'],
      ['hex number', '0x1F', '0x1F'],
      ['tilde', '~', '~'],
    ])(
      'when mock value has %s, should pass it exactly as typed',
      (_case, typed, expected) => {
        writeMockData(rootDir, ['settings:', `  state: ${typed}`])

        expect(generateMockData(rootDir).settings.state).toBe(expected)
      },
    )

    it.each([
      ['setting', (mock: BaseScreenlyMockData) => mock.settings.state, '02134'],
      [
        'metadata field',
        (mock: BaseScreenlyMockData) => mock.metadata.location,
        '02134',
      ],
      [
        'tags',
        (mock: BaseScreenlyMockData) => mock.metadata.tags,
        ['001', 'x'],
      ],
    ])(
      'when %s is alias of anchor elsewhere, should pass it exactly as typed',
      (_case, read, expected) => {
        writeMockData(rootDir, [
          'defaults:',
          '  zip: &zip 02134',
          '  tags: &tags [001, x]',
          'settings:',
          '  state: *zip',
          'metadata:',
          '  location: *zip',
          '  tags: *tags',
        ])

        expect(read(generateMockData(rootDir))).toEqual(expected)
      },
    )

    it('when manifest default looks like number, should pass it exactly as typed', () => {
      fs.writeFileSync(
        path.join(rootDir, 'screenly.yml'),
        'settings:\n  postal_code:\n    type: string\n    default_value: 02134\n',
      )

      expect(generateMockData(rootDir).settings.postal_code).toBe('02134')
    })

    it('when coordinates are quoted, should read them as numbers, as device does', () => {
      writeMockData(rootDir, [
        'metadata:',
        '  coordinates:',
        "    - '37.3861'",
        "    - '-122.0839'",
      ])

      expect(generateMockData(rootDir).metadata.coordinates).toEqual([
        37.3861, -122.0839,
      ])
    })

    it('when tags look like numbers or booleans, should pass them exactly as typed', () => {
      writeMockData(rootDir, ['metadata:', '  tags: [001, x, true, 1.10, ~]'])

      expect(generateMockData(rootDir).metadata.tags).toEqual([
        '001',
        'x',
        'true',
        '1.10',
        '~',
      ])
    })

    const invalidTags = [
      ['tags is single word', 'Lobby'],
      ['tags is blank', ''],
      ['tags is map', '{ floor: 1 }'],
      ['tag is list', '[[lobby]]'],
    ]

    it.each(invalidTags)('when %s, should keep default tags', (_case, tags) => {
      writeMockData(rootDir, ['metadata:', `  tags: ${tags}`])
      vi.spyOn(console, 'warn').mockImplementation(() => {})

      expect(generateMockData(rootDir).metadata.tags).toEqual(['Development'])
    })

    it.each(invalidTags)('when %s, should warn', (_case, tags) => {
      writeMockData(rootDir, ['metadata:', `  tags: ${tags}`])
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      generateMockData(rootDir)

      expect(warn.mock.calls).toEqual([
        [
          'Ignoring metadata.tags in mock-data.yml: expected a list of strings.',
        ],
      ])
    })

    it('when mock-data.yml is not valid YAML, should warn without quoting file', () => {
      writeMockData(rootDir, ['settings:', '  api_key: |FAKEtoken1', '    x'])
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      generateMockData(rootDir)

      expect(warn.mock.calls).toEqual([
        [
          'mock-data.yml is not valid YAML: Unexpected token at line 2, column 13. Keeping config without mock-data overrides.',
        ],
      ])
    })

    it('when screenly.yml is not valid YAML, should warn without quoting file', () => {
      fs.writeFileSync(
        path.join(rootDir, 'screenly.yml'),
        'settings:\n  api_key:\n    default_value: |FAKEtoken1\n      x\n',
      )
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      generateMockData(rootDir)

      expect(warn).toHaveBeenNthCalledWith(
        1,
        'Failed to parse screenly.yml: Unexpected token at line 3, column 21.',
      )
    })

    it('when tags is empty list, should pass no tags', () => {
      writeMockData(rootDir, ['metadata:', '  tags: []'])

      expect(generateMockData(rootDir).metadata.tags).toEqual([])
    })

    const invalidCoordinates = [
      ['latitude is out of range', '[91, 0]'],
      ['longitude is out of range', '[0, 181]'],
      ['there is one value', '[1]'],
      ['values are text', '[north, west]'],
    ]

    it.each(invalidCoordinates)(
      'when %s, should keep default coordinates',
      (_case, coordinates) => {
        writeMockData(rootDir, ['metadata:', `  coordinates: ${coordinates}`])
        vi.spyOn(console, 'warn').mockImplementation(() => {})

        expect(generateMockData(rootDir).metadata.coordinates).toEqual([
          37.3861, -122.0839,
        ])
      },
    )

    it.each(invalidCoordinates)(
      'when %s, should warn',
      (_case, coordinates) => {
        writeMockData(rootDir, ['metadata:', `  coordinates: ${coordinates}`])
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        generateMockData(rootDir)

        expect(warn.mock.calls).toEqual([
          [
            'Ignoring metadata.coordinates in mock-data.yml: expected [latitude, longitude].',
          ],
        ])
      },
    )
  })

  describe('buildDevServerConfig', () => {
    let rootDir: string

    beforeEach(() => {
      rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-app-'))
      fs.writeFileSync(path.join(rootDir, 'screenly.yml'), MANIFEST)
    })

    afterEach(() => {
      fs.rmSync(rootDir, { recursive: true, force: true })
    })

    describe('when mock-data.yml overrides metadata', () => {
      let config: ReturnType<typeof buildDevServerConfig>

      beforeEach(() => {
        writeMockData(rootDir, ['metadata:', '  location: Columbus'])
        config = buildDevServerConfig(rootDir, generateMockData(rootDir))
      })

      it('should return ready_signal from manifest', () => {
        expect(config.ready_signal).toBe(true)
      })

      it('should return string and secret settings from manifest', () => {
        expect(config.settings.map((field) => field.key)).toEqual([
          'state',
          'display_errors',
          'county',
          'api_key',
        ])
      })

      it('should return current values', () => {
        expect(config.values).toEqual({
          ...DEFAULT_SETTINGS,
          state: 'all',
          display_errors: 'false',
          county: '',
          api_key: '',
        })
      })

      it('should return metadata with override', () => {
        expect(config.metadata).toEqual({
          ...DEFAULT_METADATA,
          location: 'Columbus',
        })
      })
    })

    it('when select options are aliases, should pass them exactly as typed', () => {
      fs.writeFileSync(
        path.join(rootDir, 'screenly.yml'),
        [
          'codes:',
          '  label: &label 1.10',
          '  value: &value 007',
          'settings:',
          '  postal_code:',
          '    type: string',
          '    help_text:',
          '      properties:',
          '        type: select',
          '        options:',
          '          - label: *label',
          '            value: *value',
          '',
        ].join('\n'),
      )

      const [field] = buildDevServerConfig(
        rootDir,
        defaultScreenlyConfig,
      ).settings

      expect(field.options).toEqual([{ label: '1.10', value: '007' }])
    })

    describe('when manifest values look like numbers', () => {
      beforeEach(() => {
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
      })

      it('should pass default exactly as typed', () => {
        const [field] = buildDevServerConfig(
          rootDir,
          defaultScreenlyConfig,
        ).settings

        expect(field.default_value).toBe('02134')
      })

      it('should pass select options exactly as typed', () => {
        const [field] = buildDevServerConfig(
          rootDir,
          defaultScreenlyConfig,
        ).settings

        expect(field.options).toEqual([{ label: '1.10', value: '007' }])
      })
    })
  })
})
