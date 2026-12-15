import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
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
      vi.restoreAllMocks()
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
      ['literal block', '|'],
      ['folded block', '>'],
    ])(
      'when %s gets value of only spaces, should quote it',
      (_case, indicator) => {
        fs.writeFileSync(
          mockDataPath,
          `settings:\n  state: ${indicator}\n    Ohio\n    Texas\n`,
        )

        writeMockDataOverrides(mockDataPath, { settings: { state: ' ' } })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
          "settings:\n  state: ' '\n",
        )
      },
    )

    it.each([
      [' \n', 'settings:\n  state: "\\ \\n"\n'],
      ['\n \n', 'settings:\n  state: "\\n\\ \\n"\n'],
      ['\t\n', 'settings:\n  state: "\\t\\n"\n'],
    ])(
      'when value is only spaces and line breaks (%j), should write it escaped',
      (value, expected) => {
        fs.writeFileSync(mockDataPath, 'settings:\n  state: |\n    a\n')

        writeMockDataOverrides(mockDataPath, { settings: { state: value } })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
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
        'metadata:\n  tags: [a]\n  location: b\n',
      ],
      [
        'a section is an alias',
        'base: &base\n  a: x\n  b: keep\nsettings: *base\n',
        { settings: { a: 'y' } },
        'base: &base\n  a: x\n  b: keep\nsettings:\n  a: y\n  b: keep\n',
      ],
      [
        'a section has an anchor used elsewhere',
        'metadata: &m\n  location: Here\nother: *m\n',
        { metadata: { location: 'There' } },
        'metadata:\n  location: There\nother:\n  location: Here\n',
      ],
    ])(
      'when %s, should change only what was edited',
      (_case, source, update, expected) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, update)

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
      },
    )

    it.each([
      [
        'block value holds list-like text',
        'settings:\n  b: |\n    Items:\n    - one\n  state: Ohio\nmetadata:\n  tags:\n    - lobby\n',
        'settings:\n  b: |\n    Items:\n    - one\n  state: Texas\nmetadata:\n  tags:\n    - lobby\n',
      ],
      [
        'file uses 4-space indentation',
        'settings:\n    state: Ohio\nmetadata:\n    tags:\n        - lobby\n',
        'settings:\n    state: Texas\nmetadata:\n    tags:\n        - lobby\n',
      ],
      [
        'file has padded flow lists',
        'settings:\n  state: Ohio\n  list: [ a, b ]\n',
        'settings:\n  state: Texas\n  list: [ a, b ]\n',
      ],
      [
        'file uses CRLF line endings',
        'settings:\r\n  state: Ohio\r\n  other: x\r\n',
        'settings:\r\n  state: Texas\r\n  other: x\r\n',
      ],
      [
        'file ends with blank lines',
        'settings:\n  state: Ohio\n\n\n',
        'settings:\n  state: Texas\n\n\n',
      ],
      [
        'file has no final newline',
        'settings:\n  state: Ohio',
        'settings:\n  state: Texas',
      ],
    ])(
      'when %s, should keep rest of file as it was',
      (_case, source, expected) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, { settings: { state: 'Texas' } })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
      },
    )

    it('when the last value ends with blank lines, should keep them', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

      writeMockDataOverrides(mockDataPath, { settings: { state: 'a\n\n' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  state: |+\n    a\n\n',
      )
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
      ['number', '0123', "'0123'"],
      ['boolean', 'true', "'true'"],
      ['null', '~', "'~'"],
      ['empty value', '', "''"],
    ])(
      'when new value reads as %s, should quote it so it stays string',
      (_case, value, quoted) => {
        fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

        writeMockDataOverrides(mockDataPath, {
          settings: { state: value, county: value },
        })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
          `settings:\n  state: ${quoted}\n  county: ${quoted}\n`,
        )
      },
    )

    it.each(['%FAKEpass1', '!FAKEpass2'])(
      'when value starts like YAML directive or tag (%s), should not log it',
      (value) => {
        const warn = vi
          .spyOn(process, 'emitWarning')
          .mockImplementation(() => {})
        fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

        writeMockDataOverrides(mockDataPath, { settings: { state: value } })

        expect(warn).not.toHaveBeenCalled()
      },
    )

    it.each([
      ['%FAKEpass1', "settings:\n  state: '%FAKEpass1'\n"],
      ['!FAKEpass2', 'settings:\n  state: "!FAKEpass2"\n'],
    ])(
      'when value starts like YAML directive or tag (%s), should quote it',
      (value, expected) => {
        fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

        writeMockDataOverrides(mockDataPath, { settings: { state: value } })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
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

    describe('when mock-data.yml is not map', () => {
      const update = { settings: { state: 'Ohio' } }

      beforeEach(() => {
        fs.writeFileSync(mockDataPath, '- Ohio\n')
      })

      it('should refuse to save', () => {
        expect(() => writeMockDataOverrides(mockDataPath, update)).toThrow(
          new Error('mock-data.yml must be a map with settings and metadata.'),
        )
      })

      it('should leave file as it was', () => {
        expect(() => writeMockDataOverrides(mockDataPath, update)).toThrow()

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe('- Ohio\n')
      })
    })

    describe('when mock-data.yml is not valid YAML', () => {
      const update = { settings: { state: 'Ohio' } }

      beforeEach(() => {
        fs.writeFileSync(mockDataPath, 'settings:\n  api_key: FAKESECRET: x\n')
      })

      it('should refuse to save without quoting file in error', () => {
        expect(() => writeMockDataOverrides(mockDataPath, update)).toThrow(
          new Error(
            'mock-data.yml is not valid YAML: Nested mappings are not allowed in compact mappings at line 2, column 12.',
          ),
        )
      })

      it('should leave file as it was', () => {
        expect(() => writeMockDataOverrides(mockDataPath, update)).toThrow()

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
          'settings:\n  api_key: FAKESECRET: x\n',
        )
      })
    })
  })
})
