import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { readMockData, writeMockDataOverrides } from './mock-data-file.ts'

describe('mock-data-file', () => {
  describe('readMockData', () => {
    let dir: string
    let mockDataPath: string

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-data-'))
      mockDataPath = path.join(dir, 'mock-data.yml')
    })

    afterEach(() => {
      vi.restoreAllMocks()
      fs.rmSync(dir, { recursive: true, force: true })
    })

    describe('when aliases expand without bound', () => {
      beforeEach(() => {
        const ten = (alias: string) => Array(10).fill(alias).join(', ')
        fs.writeFileSync(
          mockDataPath,
          `a: &a [x, y, z, w]\nb: &b [${ten('*a')}]\nc: [${ten('*b')}]\n`,
        )
      })

      it('should return nothing', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})

        expect(readMockData(mockDataPath)).toBeNull()
      })

      it('should warn', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        readMockData(mockDataPath)

        expect(warn.mock.calls).toEqual([
          [
            'mock-data.yml could not be read: Excessive alias count indicates a resource exhaustion attack. Keeping config without mock-data overrides.',
          ],
        ])
      })
    })
  })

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
    ])('when update is %s, should not create file', (_case, update) => {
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

    it('when lists sit at same indent as their key, should keep that style', () => {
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

    it('when list is edited, should keep its comments and style', () => {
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

    it('when list grows, should add new items', () => {
      fs.writeFileSync(mockDataPath, 'metadata:\n  tags:\n    - Lobby\n')

      writeMockDataOverrides(mockDataPath, {
        metadata: { tags: ['Lobby', 'Floor 2'] },
      })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'metadata:\n  tags:\n    - Lobby\n    - Floor 2\n',
      )
    })

    it('when anchored value is edited, should leave its aliases as they were', () => {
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

    it('when literal block gets new lines, should stay literal block', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  csv: |\n    a,b\n')

      writeMockDataOverrides(mockDataPath, { settings: { csv: 'a,b\n1,2\n' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  csv: |\n    a,b\n    1,2\n',
      )
    })

    it.each([
      [
        'removed list item has anchor used elsewhere',
        'metadata:\n  tags: [a, &x b]\n  location: *x\n',
        { metadata: { tags: ['a'] } },
        'metadata:\n  tags: [a]\n  location: b\n',
      ],
      [
        'section is alias',
        'base: &base\n  a: x\n  b: keep\nsettings: *base\n',
        { settings: { a: 'y' } },
        'base: &base\n  a: x\n  b: keep\nsettings:\n  a: y\n  b: keep\n',
      ],
      [
        'section has anchor used elsewhere',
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

    it('when last value ends with blank lines, should keep them', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  state: Ohio\n')

      writeMockDataOverrides(mockDataPath, { settings: { state: 'a\n\n' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  state: |+\n    a\n\n',
      )
    })

    it.each([
      [
        'empty section',
        'settings: # all defaults for now\n',
        { settings: { state: 'Ohio' } },
        'settings:\n  # all defaults for now\n  state: Ohio\n',
      ],
      [
        'empty list',
        'metadata:\n  tags: # none yet\n',
        { metadata: { tags: ['Lobby'] } },
        'metadata:\n  tags:\n    # none yet\n    - Lobby\n',
      ],
    ])(
      'when %s has comment, should keep it',
      (_case, source, update, expected) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, update)

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
      },
    )

    it('when value is longer than 80 characters, should not wrap it', () => {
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

    it('when value has YAML tag, should write new value as string', () => {
      fs.writeFileSync(mockDataPath, 'settings:\n  state: !!int 5 # count\n')

      writeMockDataOverrides(mockDataPath, { settings: { state: 'Ohio' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  state: Ohio # count\n',
      )
    })

    it.each([
      [
        'without blank line',
        'settings:\n  a: x\n# end\n',
        'settings:\n  a: y\n# end\n',
      ],
      [
        'after block value',
        'settings:\n  a: |\n    hi\n# end\n',
        'settings:\n  a: y\n# end\n',
      ],
      [
        'after blank line',
        'settings:\n  a: x\n\n# end\n',
        'settings:\n  a: y\n\n# end\n',
      ],
      [
        'in two blocks',
        'settings:\n  a: x\n# c1\n\n# c2\n',
        'settings:\n  a: y\n# c1\n\n# c2\n',
      ],
      [
        'with CRLF line endings',
        'settings:\r\n  a: x\r\n# c1\r\n\r\n# c2\r\n',
        'settings:\r\n  a: y\r\n# c1\r\n\r\n# c2\r\n',
      ],
      [
        'indented after blank line',
        'settings:\n  a: x\n\n  # indented\n',
        'settings:\n  a: y\n\n  # indented\n',
      ],
      [
        'indented without blank line',
        'settings:\n  a: x\n  # indented\n',
        'settings:\n  a: y\n  # indented\n',
      ],
    ])(
      'when file ends with comment %s, should keep its spacing',
      (_case, source, expected) => {
        fs.writeFileSync(mockDataPath, source)

        writeMockDataOverrides(mockDataPath, { settings: { a: 'y' } })

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(expected)
      },
    )

    it('when nested section ends with comment after blank line, should keep blank line', () => {
      fs.writeFileSync(
        mockDataPath,
        'settings:\n  a: x\n\n  # about a\nmetadata:\n  location: Here\n',
      )

      writeMockDataOverrides(mockDataPath, { metadata: { location: 'There' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        'settings:\n  a: x\n\n  # about a\nmetadata:\n  location: There\n',
      )
    })

    it('when file starts with byte order mark, should keep it and indentation', () => {
      fs.writeFileSync(mockDataPath, '\uFEFFsettings:\r\n    a: x\r\n')

      writeMockDataOverrides(mockDataPath, { settings: { a: 'z' } })

      expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
        '\uFEFFsettings:\r\n    a: z\r\n',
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
        try {
          writeMockDataOverrides(mockDataPath, update)
        } catch {
          // Refused, as the test above checks.
        }

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe('- Ohio\n')
      })
    })

    describe('when mock-data.yml is not valid YAML', () => {
      const update = { settings: { state: 'Ohio' } }

      beforeEach(() => {
        fs.writeFileSync(
          mockDataPath,
          'settings:\n  api_key: |FAKEsecret1\n    x\n',
        )
      })

      it('should refuse to save without quoting file in error', () => {
        expect(() => writeMockDataOverrides(mockDataPath, update)).toThrow(
          new Error(
            'mock-data.yml is not valid YAML: Unexpected token at line 2, column 13.',
          ),
        )
      })

      it('should leave file as it was', () => {
        try {
          writeMockDataOverrides(mockDataPath, update)
        } catch {
          // Refused, as the test above checks.
        }

        expect(fs.readFileSync(mockDataPath, 'utf8')).toBe(
          'settings:\n  api_key: |FAKEsecret1\n    x\n',
        )
      })
    })
  })
})
