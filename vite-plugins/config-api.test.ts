import { describe, it, expect } from 'vitest'
import { DEV_SERVER_CONFIG_PATH, validateConfigUpdate } from './config-api.ts'
import { DEV_SERVER_CONFIG_PATH as PANEL_CONFIG_PATH } from '../src/components/dev-tools/dev-server-config.ts'

describe('config-api', () => {
  describe('DEV_SERVER_CONFIG_PATH', () => {
    it('when panel requests config, should use same path', () => {
      expect(DEV_SERVER_CONFIG_PATH).toBe(PANEL_CONFIG_PATH)
    })
  })

  describe('validateConfigUpdate', () => {
    const allowed = ['state', 'county']

    it('when body has manifest settings and editable metadata, should accept it', () => {
      const body = {
        settings: { state: 'Ohio', county: '' },
        metadata: {
          location: 'Columbus',
          coordinates: [39.96, -83],
          tags: ['Lobby'],
        },
      }
      expect(validateConfigUpdate(body, allowed)).toEqual({ value: body })
    })

    it.each([
      ['body is not object', null, 'Expected a JSON object.'],
      [
        'body has unknown top-level field',
        { cors_proxy_url: 'x' },
        'Unknown fields: cors_proxy_url.',
      ],
      [
        'setting is not in manifest',
        { settings: { theme: 'dark' } },
        'Unknown setting: theme.',
      ],
      [
        'setting is not string',
        { settings: { state: true } },
        'Setting state must be a string.',
      ],
      [
        'settings is not an object',
        { settings: [] },
        '`settings` must be an object.',
      ],
      [
        'metadata field is not editable',
        { metadata: { hardware: 'pi' } },
        'Unknown metadata field: hardware.',
      ],
      [
        'latitude is out of range',
        { metadata: { coordinates: [91, 0] } },
        'coordinates must be [latitude, longitude].',
      ],
      [
        'tags is not a list',
        { metadata: { tags: 'Lobby' } },
        'tags must be a list of strings.',
      ],
      [
        'location is not a string',
        { metadata: { location: 1 } },
        'location must be a string.',
      ],
    ])('when %s, should reject it', (_case, body, error) => {
      expect(validateConfigUpdate(body, allowed)).toEqual({ error })
    })
  })
})
