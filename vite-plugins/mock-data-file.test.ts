import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import YAML from 'yaml'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { writeMockDataOverrides } from './mock-data-file.ts'

describe('mock-data-file', () => {
  describe('writeMockDataOverrides', () => {
    let dir: string
    let mockDataPath: string

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-app-'))
      mockDataPath = path.join(dir, 'mock-data.yml')
    })

    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true })
    })

    it('when mock-data.yml does not exist, should create it', () => {
      writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } })
      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  state: Ohio\n',
      )
    })

    it.each([
      ['empty', {}],
      ['empty sections', { settings: {}, metadata: {} }],
    ])('when the update is %s, should not create the file', (_case, update) => {
      writeMockDataOverrides(mockDataPath, update)

      expect(fs.existsSync(mockDataPath)).toBe(false)
    })

    it('when mock-data.yml has comments and other keys, should keep them', () => {
      fs.writeFileSync(
        mockDataPath,
        [
          '# Local overrides',
          'settings:',
          '  state: California # default for demos',
          '  county:',
          'metadata:',
          '  hostname: dev-box',
          '  tags:',
          '    - Lobby',
          '',
        ].join('\n'),
      )

      writeMockDataOverrides(mockDataPath, {
        settings: { state: 'Ohio', county: '' },
        metadata: { tags: ['Lobby', 'Ohio'], coordinates: [39.96, -83] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        [
          '# Local overrides',
          'settings:',
          '  state: Ohio # default for demos',
          "  county: ''",
          'metadata:',
          '  hostname: dev-box',
          '  tags:',
          '    - Lobby',
          '    - Ohio',
          '  coordinates:',
          '    - 39.96',
          '    - -83',
          '',
        ].join('\n'),
      )
    })

    it('when lists sit at the same indent as their key, should keep that style', () => {
      fs.writeFileSync(
        mockDataPath,
        [
          'metadata:',
          '  coordinates:',
          "  - '37.3861'",
          "  - '-122.0839'",
          '  tags:',
          '  - Lobby',
          '',
        ].join('\n'),
      )

      writeMockDataOverrides(mockDataPath, {
        metadata: { tags: ['Lobby', 'Ohio'] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        [
          'metadata:',
          '  coordinates:',
          "  - '37.3861'",
          "  - '-122.0839'",
          '  tags:',
          '  - Lobby',
          '  - Ohio',
          '',
        ].join('\n'),
      )
    })

    it('when a list is edited, should keep its comments and style', () => {
      fs.writeFileSync(
        mockDataPath,
        [
          'metadata:',
          '  tags:',
          '    # where the screen is',
          '    - Lobby # main entrance',
          '    - Floor 2 # old',
          '    - Annex',
          '  coordinates: [1, 2] # office',
          '',
        ].join('\n'),
      )

      writeMockDataOverrides(mockDataPath, {
        metadata: { tags: ['Lobby', 'Floor 3'], coordinates: [3, 4] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        [
          'metadata:',
          '  tags:',
          '    # where the screen is',
          '    - Lobby # main entrance',
          '    - Floor 3 # old',
          '  coordinates: [3, 4] # office',
          '',
        ].join('\n'),
      )
    })

    it('when coordinates are quoted strings, should keep them quoted', () => {
      fs.writeFileSync(
        mockDataPath,
        "metadata:\n  coordinates:\n    - '37.3861'\n    - '-122.0839'\n",
      )

      writeMockDataOverrides(mockDataPath, {
        metadata: { coordinates: [40.5, -73.25] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        "metadata:\n  coordinates:\n    - '40.5'\n    - '-73.25'\n",
      )
    })

    it('when a list grows, should add the new items', () => {
      fs.writeFileSync(mockDataPath, 'metadata:\n  tags:\n    - Lobby\n')

      writeMockDataOverrides(mockDataPath, {
        metadata: { tags: ['Lobby', 'Floor 2'] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'metadata:\n  tags:\n    - Lobby\n    - Floor 2\n',
      )
    })

    it('when an anchored value is edited, should leave its aliases as they were', () => {
      fs.writeFileSync(
        mockDataPath,
        [
          'settings:',
          '  state: &home Ohio',
          '  backup_state: *home',
          'metadata:',
          '  tags: &tags [Lobby]',
          '',
          'defaults:',
          '  tags: *tags',
          '',
        ].join('\n'),
      )

      writeMockDataOverrides(mockDataPath, {
        settings: { state: 'Texas' },
        metadata: { tags: ['Annex'] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        [
          'settings:',
          '  state: Texas',
          '  backup_state: Ohio',
          'metadata:',
          '  tags: [Annex]',
          '',
          'defaults:',
          '  tags: [Lobby]',
          '',
        ].join('\n'),
      )
    })

    it.each([
      ['a literal block', '|'],
      ['a folded block', '>'],
    ])(
      'when %s gets a value of only spaces, should keep the spaces',
      (_case, indicator) => {
        fs.writeFileSync(
          mockDataPath,
          `settings:\n  state: ${indicator}\n    Ohio\n    Texas\n`,
        )

        writeMockDataOverrides(mockDataPath, { settings: { state: ' ' } })

        expect(
          YAML.parse(fs.readFileSync(mockDataPath, 'utf8')).settings.state,
        ).toBe(' ')
      },
    )

    it.each([' \n', '\n \n', '\t\n'])(
      'when a value is only spaces and line breaks (%j), should keep it exactly',
      (value) => {
        fs.writeFileSync(mockDataPath, 'settings:\n  state: |\n    a\n')

        writeMockDataOverrides(mockDataPath, { settings: { state: value } })

        expect(
          YAML.parse(fs.readFileSync(mockDataPath, 'utf8')).settings.state,
        ).toBe(value)
      },
    )

    it('when a literal block gets new lines, should stay a literal block', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  csv: |\n    a,b\n')

      writeMockDataOverrides(mockDataPath, { settings: { csv: 'a,b\n1,2\n' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  csv: |\n    a,b\n    1,2\n',
      )
    })

    it.each([
      [
        'a removed list item has an anchor used elsewhere',
        'metadata:\n  tags: [a, &x b]\n  location: *x\n',
        { metadata: { tags: ['a'] } },
        { metadata: { tags: ['a'], location: 'b' } },
      ],
      [
        'a section is an alias',
        'base: &base\n  a: x\n  b: keep\nsettings: *base\n',
        { settings: { a: 'y' } },
        { base: { a: 'x', b: 'keep' }, settings: { a: 'y', b: 'keep' } },
      ],
      [
        'a section has an anchor used elsewhere',
        'metadata: &m\n  location: Here\nother: *m\n',
        { metadata: { location: 'There' } },
        { metadata: { location: 'There' }, other: { location: 'Here' } },
      ],
    ])(
      'when %s, should change only what was edited',
      (_case, source, update, expected) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, update)

        expect(YAML.parse(fs.readFileSync(mockDataPath, 'utf8'))).toEqual(
          expected,
        )
      },
    )

    it.each([
      [
        'a block value holds list-like text',
        'settings:\n  b: |\n    Items:\n    - one\n  state: Ohio\nmetadata:\n  tags:\n    - lobby\n',
      ],
      [
        'it uses 4-space indentation',
        'settings:\n    state: Ohio\nmetadata:\n    tags:\n        - lobby\n',
      ],
      [
        'it has padded flow lists',
        'settings:\n  state: Ohio\n  list: [ a, b ]\n',
      ],
      [
        'it uses CRLF line endings',
        'settings:\r\n  state: Ohio\r\n  other: x\r\n',
      ],
      ['it ends with blank lines', 'settings:\n  state: Ohio\n\n\n'],
      ['it has no final newline', 'settings:\n  state: Ohio'],
    ])(
      'when %s, should keep the rest of the file as it was',
      (_case, source) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, { settings: { state: 'Texas' } })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
          source.replace('state: Ohio', 'state: Texas'),
        )
      },
    )

    it('when the last value ends with blank lines, should keep them', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

      writeMockDataOverrides(mockDataPath, { settings: { state: 'a\n\n' } })

      expect(
        YAML.parse(fs.readFileSync(mockDataPath, 'utf8')).settings.state,
      ).toBe('a\n\n')
    })

    it.each([
      [
        'an empty section',
        'settings: # all defaults for now\n',
        { settings: { state: 'Ohio' } },
        'settings:\n  # all defaults for now\n  state: Ohio\n',
      ],
      [
        'an empty list',
        'metadata:\n  tags: # none yet\n',
        { metadata: { tags: ['Lobby'] } },
        'metadata:\n  tags:\n    # none yet\n    - Lobby\n',
      ],
    ])(
      'when %s has a comment, should keep it',
      (_case, source, update, expected) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, update)

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
      },
    )

    it('when a value is longer than 80 characters, should not wrap it', () => {
      const description = 'A long menu description. '.repeat(5).trim()
      fs.writeFileSync(
        mockDataPath,
        `settings:\n  description: ${description}\n  state: California\n`,
      )

      writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        `settings:\n  description: ${description}\n  state: Ohio\n`,
      )
    })

    it('when other values look like numbers, should write them back exactly as typed', () => {
      const untouched = [
        '  zip: 0123',
        '  id: 12345678901234567890',
        '  version: 1.10',
        '  hex: 0x1F',
        '  exp: 1e3',
        '  flag: TRUE',
        '  nothing: ~',
      ]
      fs.writeFileSync(
        mockDataPath,
        ['settings:', '  state: Ohio', ...untouched, ''].join('\n'),
      )

      writeMockDataOverrides(mockDataPath, { settings: { state: 'Texas' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        ['settings:', '  state: Texas', ...untouched, ''].join('\n'),
      )
    })

    it.each([
      ['a number', '0123'],
      ['a boolean', 'true'],
      ['a null', '~'],
      ['an empty value', ''],
    ])(
      'when a new value reads as %s, should quote it so it stays a string',
      (_case, value) => {
        fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

        writeMockDataOverrides(mockDataPath, {
          settings: { state: value, county: value },
        })

        expect(
          YAML.parse(fs.readFileSync(mockDataPath, 'utf8')).settings,
        ).toEqual({ state: value, county: value })
      },
    )

    it.each(['%FAKEpass1', '!FAKEpass2'])(
      'when a value starts like a YAML directive or tag (%s), should save it without logging it',
      (value) => {
        const warn = vi
          .spyOn(process, 'emitWarning')
          .mockImplementation(() => {})
        fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

        writeMockDataOverrides(mockDataPath, { settings: { state: value } })

        expect(warn).not.toHaveBeenCalled()
        expect(
          YAML.parse(fs.readFileSync(mockDataPath, 'utf8')).settings.state,
        ).toBe(value)
        warn.mockRestore()
      },
    )

    it('when a value has a YAML tag, should write the new value as a string', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  state: !!int 5 # count\n')

      writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  state: Ohio # count\n',
      )
    })

    it('when mock-data.yml has only comments, should keep them', () => {
      fs.writeFileSync(mockDataPath, '# Local overrides\n')

      writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        '# Local overrides\n\nsettings:\n  state: Ohio\n',
      )
    })

    it('when mock-data.yml is not a map, should refuse to overwrite it', () => {
      fs.writeFileSync(mockDataPath, '- Ohio\n')

      expect(() =>
        writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } }),
      ).toThrow('mock-data.yml must be a map with settings and metadata.')
      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe('- Ohio\n')
    })

    it('when mock-data.yml is not valid YAML, should not quote the file in the error', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  api_key: FAKESECRET: x\n')

      expect(() =>
        writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } }),
      ).toThrow(
        new Error(
          'mock-data.yml is not valid YAML: Nested mappings are not allowed in compact mappings at line 2, column 12.',
        ),
      )
    })

    it('when mock-data.yml is not valid YAML, should refuse to overwrite it', () => {
      fs.writeFileSync(mockDataPath, 'settings: [unclosed\n')
      expect(() =>
        writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } }),
      ).toThrow('mock-data.yml is not valid YAML')
      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings: [unclosed\n',
      )
    })
  })
})
