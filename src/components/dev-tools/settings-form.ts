import {
  DEV_SERVER_CONFIG_PATH,
  type DevServerConfig,
  type DevServerConfigUpdate,
  type DevServerSettingField,
} from './dev-server-config.js'
import type { ScreenlyMetadata } from '../../types/index.js'

const SETTING_ID_PREFIX = 'devtools-setting-'
const METADATA_ID_PREFIX = 'devtools-metadata-'

export function groupSettingFields(fields: DevServerSettingField[]): {
  basic: DevServerSettingField[]
  advanced: DevServerSettingField[]
} {
  const sorted = fields
    .map((field, index) => ({ field, index }))
    .sort((a, b) => {
      const orderA = a.field.display_order ?? Number.POSITIVE_INFINITY
      const orderB = b.field.display_order ?? Number.POSITIVE_INFINITY
      if (orderA === orderB) return a.index - b.index
      return orderA - orderB
    })
    .map(({ field }) => field)

  return {
    basic: sorted.filter((field) => !field.advanced),
    advanced: sorted.filter((field) => field.advanced),
  }
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), props)
  element.append(...children)
  return element
}

type SettingInput = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

function createSelect(
  fieldOptions: NonNullable<DevServerSettingField['options']>,
  name: string,
  value: string,
  id: string,
): HTMLSelectElement {
  const select = createElement('select', { id, name })
  const options = [...fieldOptions]
  if (!options.some((option) => option.value === value)) {
    let label = value
    if (value === '') label = '(blank)'
    options.unshift({ label, value })
  }
  for (const option of options) {
    select.append(
      createElement('option', {
        value: option.value,
        textContent: option.label,
        selected: option.value === value,
      }),
    )
  }
  return select
}

function createInput(
  field: DevServerSettingField,
  value: string,
  id: string,
): SettingInput {
  if (field.input === 'select' && field.options) {
    return createSelect(field.options, field.key, value, id)
  }

  if (field.input === 'boolean') {
    const input = createElement('input', {
      id,
      name: field.key,
      type: 'checkbox',
      checked: value.toLowerCase() === 'true',
    })
    input.setAttribute('role', 'switch')
    return input
  }

  if (field.input === 'textarea') {
    // An <input> would drop the line breaks in a multi-line value.
    return createElement('textarea', {
      id,
      name: field.key,
      value,
      rows: 4,
      autocomplete: 'off',
      spellcheck: false,
      placeholder: field.default_value,
    })
  }

  let type = 'text'
  let step = ''
  let placeholder = field.default_value
  if (
    field.input === 'number' &&
    fitsNumberField(value) &&
    fitsNumberField(field.default_value)
  ) {
    // Without step="any", a price like 13.99 fails validation and blocks Save.
    type = 'number'
    step = 'any'
  }
  const isSecret = field.type === 'secret' || field.input === 'secret'
  if (isSecret) {
    // A placeholder is plain text, so it would show the default secret.
    placeholder = ''
    type = 'password'
    if (masksTextWithCss()) type = 'text'
  }
  let autocomplete: HTMLInputElement['autocomplete'] = 'off'
  // Browsers ignore "off" on a password field but won't fill in a saved
  // login for "new-password".
  if (type === 'password') autocomplete = 'new-password'

  const input = createElement('input', {
    id,
    name: field.key,
    type,
    step,
    value,
    autocomplete,
    spellcheck: false,
    placeholder,
  })
  if (isSecret) input.classList.add('secret')
  return input
}

/**
 * A number field shows only numbers, so a value like `Infinity` would show
 * as blank and couldn't be typed back. Such settings get a text field.
 */
function fitsNumberField(value: string): boolean {
  return value === '' || /^-?(\d+(\.\d+)?|\.\d+)([eE][-+]?\d+)?$/.test(value)
}

/**
 * Password managers ignore autocomplete="off" on type="password" and may fill
 * in a saved login or offer to save the secret. Where CSS can mask a text
 * field, use that instead; elsewhere fall back to type="password".
 */
function masksTextWithCss(): boolean {
  return globalThis.CSS?.supports?.('-webkit-text-security', 'disc') === true
}

export function createSettingRows(
  fields: DevServerSettingField[],
  values: Record<string, string>,
): HTMLDivElement[] {
  return fields.map((field) => {
    const id = `${SETTING_ID_PREFIX}${field.key}`
    const value = values[field.key] ?? field.default_value
    const input = createInput(field, value, id)
    input.dataset.settingKey = field.key
    input.dataset.input = field.input

    const label = createElement('label', {
      htmlFor: id,
      textContent: field.title,
    })
    if (field.is_global) {
      label.append(
        createElement('span', { className: 'tag', textContent: 'global' }),
      )
    }

    let layout = 'stacked'
    if (field.input === 'boolean') layout = 'switch'
    const row = createElement('div', { className: `field field--${layout}` })
    row.append(label, input)

    if (field.help_text) {
      const help = createElement('div', {
        className: 'field__help',
        id: `${id}-help`,
        textContent: field.help_text,
      })
      input.setAttribute('aria-describedby', help.id)
      row.append(help)
    }
    return row
  })
}

export function readSettingValues(root: ParentNode): Record<string, string> {
  const values: Record<string, string> = {}
  root.querySelectorAll<SettingInput>('[data-setting-key]').forEach((input) => {
    let value = input.value
    if (input instanceof HTMLInputElement && input.type === 'checkbox') {
      value = String(input.checked)
    }
    values[input.dataset.settingKey!] = value
  })
  return values
}

function createMetadataInput(
  common: Partial<HTMLInputElement & HTMLTextAreaElement>,
  props: Partial<HTMLInputElement>,
): HTMLInputElement | HTMLTextAreaElement {
  // One tag per line, so a tag can contain a comma.
  if (common.name === 'tags') {
    return createElement('textarea', { ...common, rows: 3 })
  }
  return createElement('input', { ...common, type: 'text', ...props })
}

export function createMetadataRows(
  metadata: ScreenlyMetadata,
): HTMLDivElement[] {
  const row = (
    name: string,
    title: string,
    value: string,
    props: Partial<HTMLInputElement> = {},
  ) => {
    const id = `${METADATA_ID_PREFIX}${name}`
    const input = createMetadataInput(
      { id, name, value, autocomplete: 'off', spellcheck: false },
      props,
    )
    input.dataset.metadataKey = name
    return createElement('div', { className: 'field field--stacked' }, [
      createElement('label', { htmlFor: id, textContent: title }),
      input,
    ])
  }

  const [latitude, longitude] = metadata.coordinates ?? [0, 0]
  const coordinateProps = { type: 'number', step: 'any', required: true }
  return [
    row('screen_name', 'Screen name', metadata.screen_name ?? ''),
    row('location', 'Location', metadata.location ?? ''),
    row('latitude', 'Latitude', String(latitude), {
      ...coordinateProps,
      min: '-90',
      max: '90',
    }),
    row('longitude', 'Longitude', String(longitude), {
      ...coordinateProps,
      min: '-180',
      max: '180',
    }),
    row('tags', 'Tags (one per line)', (metadata.tags ?? []).join('\n')),
  ]
}

export function readMetadataValues(
  root: ParentNode,
): NonNullable<DevServerConfigUpdate['metadata']> {
  // Settings can share these names, so match the metadata marker instead.
  const value = (name: string) =>
    root.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-metadata-key="${name}"]`,
    )?.value ?? ''

  return {
    screen_name: value('screen_name'),
    location: value('location'),
    coordinates: [Number(value('latitude')), Number(value('longitude'))],
    tags: value('tags')
      .split('\n')
      .map((tag) => tag.trim())
      .filter(Boolean),
  }
}

export async function fetchDevServerConfig(): Promise<DevServerConfig> {
  const response = await fetch(DEV_SERVER_CONFIG_PATH, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw new Error(`Dev server returned ${response.status}`)
  }
  return (await response.json()) as DevServerConfig
}

export async function saveDevServerConfig(
  update: DevServerConfigUpdate,
): Promise<DevServerConfig> {
  const response = await fetch(DEV_SERVER_CONFIG_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  })
  const body = (await response.json().catch(() => ({}))) as {
    error?: string
  }
  if (!response.ok) {
    throw new Error(body.error ?? `Dev server returned ${response.status}`)
  }
  return body as DevServerConfig
}
