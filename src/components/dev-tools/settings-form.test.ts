import { describe, it, expect, afterEach, vi } from 'vitest'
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
    it('when a setting is a select, should render its options', () => {
      const form = render(createSettingRows([stateField], { state: 'Ohio' }))
      const select = form.querySelector('select')!

      expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
        ['all', 'Everywhere'],
        ['Ohio', 'Ohio'],
      ])
      expect(select.value).toBe('Ohio')
    })

    it('when the current value is not an option, should add and select it', () => {
      const form = render(
        createSettingRows([stateField], { state: 'Atlantis' }),
      )
      const select = form.querySelector('select')!

      expect([...select.options].map((o) => o.value)).toEqual([
        'Atlantis',
        'all',
        'Ohio',
      ])
      expect(select.value).toBe('Atlantis')
    })

    it('when a setting is a boolean, should render a checked switch for TRUE', () => {
      const form = render(
        createSettingRows([field('display_errors', { input: 'boolean' })], {
          display_errors: 'TRUE',
        }),
      )
      const input = form.querySelector('input')!

      expect(input.type).toBe('checkbox')
      expect(input.getAttribute('role')).toBe('switch')
      expect(input.checked).toBe(true)
    })

    it('when CSS can mask text, should mask a secret without a password field', () => {
      vi.stubGlobal('CSS', {
        supports: (property: string, value: string) =>
          property === '-webkit-text-security' && value === 'disc',
      })

      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))
      const input = form.querySelector('input')!

      expect([input.type, input.className]).toEqual(['text', 'secret'])
    })

    it('when CSS cannot mask text, should fall back to a password field that saved logins skip', () => {
      vi.stubGlobal('CSS', { supports: () => false })

      const form = render(createSettingRows([apiKeyField], { api_key: 'abc' }))
      const input = form.querySelector('input')!

      expect([input.type, input.className, input.autocomplete]).toEqual([
        'password',
        'secret',
        'new-password',
      ])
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

        expect([input.type, input.value]).toEqual(['text', value])
      },
    )

    it('when a setting is a textarea, should keep its line breaks', () => {
      const csv = 'Name,Age\nJohn,25\nJane,30'
      const form = render(
        createSettingRows([field('content', { input: 'textarea' })], {
          content: csv,
        }),
      )

      expect(form.querySelector('textarea')!.value).toBe(csv)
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
