import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import {
  createMetadataRows,
  createSettingRows,
  groupSettingFields,
  readMetadataValues,
  readSettingValues,
} from './settings-form'
import type { DevServerSettingField } from './dev-server-config'

function field(
  key: string,
  overrides: Partial<DevServerSettingField> = {},
): DevServerSettingField {
  return {
    key,
    title: key,
    type: 'string',
    input: 'string',
    default_value: '',
    optional: true,
    is_global: false,
    help_text: '',
    advanced: false,
    ...overrides,
  }
}

function render(rows: HTMLElement[]): HTMLFormElement {
  const form = document.createElement('form')
  form.append(...rows)
  document.body.append(form)
  return form
}

const stateField = field('state', {
  input: 'select',
  options: [
    { label: 'Everywhere', value: 'all' },
    { label: 'Ohio', value: 'Ohio' },
  ],
})

const apiKeyField = field('api_key', {
  type: 'secret',
  input: 'secret',
  title: 'API key',
  help_text: 'From the vendor.',
  is_global: true,
})

describe('settings-form', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  describe('groupSettingFields', () => {
    const { basic, advanced } = groupSettingFields([
      field('no_order_a'),
      field('second', { display_order: 2 }),
      field('advanced_first', { display_order: 1, advanced: true }),
      field('no_order_b'),
      field('first', { display_order: 1 }),
    ])

    it('when fields have a display_order, should sort by it, then by manifest order', () => {
      expect(basic.map((f) => f.key)).toEqual([
        'first',
        'second',
        'no_order_a',
        'no_order_b',
      ])
    })

    it('when a field is advanced, should put it in the advanced group', () => {
      expect(advanced.map((f) => f.key)).toEqual(['advanced_first'])
    })
  })

  describe('createSettingRows', () => {
    it('when setting is select, should render its options', () => {
      const form = render(createSettingRows([stateField], { state: 'Ohio' }))
      const select = form.querySelector('select')!

      expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
        ['all', 'Everywhere'],
        ['Ohio', 'Ohio'],
      ])
    })

    it('when setting is select, should select current value', () => {
      const form = render(createSettingRows([stateField], { state: 'Ohio' }))

      expect(form.querySelector('select')!.value).toBe('Ohio')
    })

    it('when current value is not an option, should add it first', () => {
      const form = render(
        createSettingRows([stateField], { state: 'Atlantis' }),
      )
      const select = form.querySelector('select')!

      expect([...select.options].map((o) => o.value)).toEqual([
        'Atlantis',
        'all',
        'Ohio',
      ])
    })

    it('when current value is not an option, should select it', () => {
      const form = render(
        createSettingRows([stateField], { state: 'Atlantis' }),
      )

      expect(form.querySelector('select')!.value).toBe('Atlantis')
    })

    describe('when setting is boolean', () => {
      let input: HTMLInputElement

      beforeEach(() => {
        const form = render(
          createSettingRows([field('display_errors', { input: 'boolean' })], {
            display_errors: 'TRUE',
          }),
        )
        input = form.querySelector('input')!
      })

      it('should render checkbox with switch role', () => {
        expect({
          type: input.type,
          role: input.getAttribute('role'),
        }).toEqual({ type: 'checkbox', role: 'switch' })
      })

      it('when value is TRUE, should check it', () => {
        expect(input.checked).toBe(true)
      })
    })

    it('when CSS can mask text, should mask a secret without a password field', () => {
      vi.stubGlobal('CSS', {
        supports: (property: string, value: string) =>
          property === '-webkit-text-security' && value === 'disc',
      })

      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))
      const input = form.querySelector('input')!

      expect({ type: input.type, className: input.className }).toEqual({
        type: 'text',
        className: 'secret',
      })
    })

    it('when CSS cannot mask text, should fall back to password field', () => {
      vi.stubGlobal('CSS', { supports: () => false })

      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))

      expect(form.querySelector('input')!.type).toBe('password')
    })

    it('when CSS cannot mask text, should keep saved logins out of password field', () => {
      vi.stubGlobal('CSS', { supports: () => false })

      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))

      expect(form.querySelector('input')!.autocomplete).toBe('new-password')
    })

    it('when a secret is blank, should not show its default as a placeholder', () => {
      const form = render(
        createSettingRows(
          [field('api_key', { type: 'secret', default_value: 'sk-default' })],
          { api_key: '' },
        ),
      )

      expect(form.querySelector('input')!.placeholder).toBe('')
    })

    it('when a number setting has a decimal value, should accept it', () => {
      const form = render(
        createSettingRows([field('price', { input: 'number' })], {
          price: '13.99',
        }),
      )

      expect(form.checkValidity()).toBe(true)
    })

    it.each([
      ['the default is Infinity', 'Infinity', '5'],
      ['the value is not a number', '10', 'all'],
    ])(
      'when a number setting %s, should use a text field that can hold it',
      (_case, defaultValue, value) => {
        const form = render(
          createSettingRows(
            [field('max', { input: 'number', default_value: defaultValue })],
            { max: value },
          ),
        )
        const input = form.querySelector('input')!

        expect({ type: input.type, value: input.value }).toEqual({
          type: 'text',
          value,
        })
      },
    )

    it('when setting is textarea, should show its line breaks', () => {
      const csv = 'Name,Age\nJohn,25\nJane,30'
      const form = render(
        createSettingRows([field('content', { input: 'textarea' })], {
          content: csv,
        }),
      )

      expect(form.querySelector('textarea')!.value).toBe(csv)
    })

    it('when setting is textarea, should read back its line breaks', () => {
      const csv = 'Name,Age\nJohn,25\nJane,30'
      const form = render(
        createSettingRows([field('content', { input: 'textarea' })], {
          content: csv,
        }),
      )

      expect(readSettingValues(form)).toEqual({ content: csv })
    })

    it('when a setting is global, should tag its label', () => {
      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))

      expect(form.querySelector('input')!.labels?.[0].textContent).toBe(
        'API keyglobal',
      )
    })

    it('when a setting has help text, should describe the input with it', () => {
      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))
      const input = form.querySelector('input')!

      expect(
        document.getElementById(input.getAttribute('aria-describedby')!)!
          .textContent,
      ).toBe('From the vendor.')
    })

    it('when a setting has no value, should use its default value', () => {
      const form = render(
        createSettingRows([field('county', { default_value: 'Cook' })], {}),
      )

      expect(form.querySelector('input')!.value).toBe('Cook')
    })
  })

  describe('readSettingValues', () => {
    it('when a switch is toggled, should read it back as a string', () => {
      const form = render(
        createSettingRows(
          [field('county'), field('display_errors', { input: 'boolean' })],
          { county: 'Cook', display_errors: 'false' },
        ),
      )

      form.querySelector<HTMLInputElement>('[type="checkbox"]')!.click()

      expect(readSettingValues(form)).toEqual({
        county: 'Cook',
        display_errors: 'true',
      })
    })
  })

  describe('createMetadataRows and readMetadataValues', () => {
    const metadata = {
      coordinates: [41.88, -87.63] as [number, number],
      hostname: 'dev',
      screen_name: 'Lobby',
      hardware: 'x86',
      location: 'Chicago',
      screenly_version: 'dev',
      tags: ['Lobby', 'North'],
    }

    it('when nothing is edited, should read back the editable metadata', () => {
      const form = render(createMetadataRows(metadata))

      expect(readMetadataValues(form)).toEqual({
        screen_name: 'Lobby',
        location: 'Chicago',
        coordinates: [41.88, -87.63],
        tags: ['Lobby', 'North'],
      })
    })

    it('when a setting has the same name as a metadata field, should read the metadata field', () => {
      const form = render([
        ...createSettingRows([field('location'), field('tags')], {
          location: 'Setting value',
          tags: 'Setting tags',
        }),
        ...createMetadataRows(metadata),
      ])

      const { location, tags } = readMetadataValues(form)

      expect({ location, tags }).toEqual({
        location: 'Chicago',
        tags: ['Lobby', 'North'],
      })
    })

    it('when a tag contains a comma, should keep it as one tag', () => {
      const form = render(
        createMetadataRows({ ...metadata, tags: ['Chicago, IL', 'North'] }),
      )

      expect(readMetadataValues(form).tags).toEqual(['Chicago, IL', 'North'])
    })

    it('when tags are typed with spaces and blank lines, should trim and drop them', () => {
      const form = render(createMetadataRows(metadata))

      form.querySelector<HTMLTextAreaElement>('[name="tags"]')!.value =
        ' Lobby \n\n South \n'

      expect(readMetadataValues(form).tags).toEqual(['Lobby', 'South'])
    })
  })
})
