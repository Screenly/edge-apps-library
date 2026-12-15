/* eslint-disable max-lines-per-function */
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  isNightForTimestamp,
  getWeatherIconKey,
  getWeatherIconUrl,
  getCityName,
  fetchCurrentWeatherData,
} from './weather'
import { setupScreenlyMock } from '../test/mock'

describe('weather', () => {
  describe('isNightForTimestamp', () => {
    test('should return true for nighttime hours (8 PM - 5 AM)', () => {
      // Create timestamps for specific hours in UTC
      const makeTimestamp = (hour: number) => {
        const date = new Date('2024-01-15T00:00:00Z')
        date.setUTCHours(hour)
        return Math.floor(date.getTime() / 1000)
      }

      // Night hours: <= 5 or >= 20
      expect(isNightForTimestamp(makeTimestamp(0), 'UTC')).toBe(true) // 12 AM
      expect(isNightForTimestamp(makeTimestamp(3), 'UTC')).toBe(true) // 3 AM
      expect(isNightForTimestamp(makeTimestamp(5), 'UTC')).toBe(true) // 5 AM
      expect(isNightForTimestamp(makeTimestamp(20), 'UTC')).toBe(true) // 8 PM
      expect(isNightForTimestamp(makeTimestamp(23), 'UTC')).toBe(true) // 11 PM
    })

    test('should return false for daytime hours (6 AM - 7 PM)', () => {
      const makeTimestamp = (hour: number) => {
        const date = new Date('2024-01-15T00:00:00Z')
        date.setUTCHours(hour)
        return Math.floor(date.getTime() / 1000)
      }

      // Day hours: 6-19
      expect(isNightForTimestamp(makeTimestamp(6), 'UTC')).toBe(false) // 6 AM
      expect(isNightForTimestamp(makeTimestamp(12), 'UTC')).toBe(false) // Noon
      expect(isNightForTimestamp(makeTimestamp(19), 'UTC')).toBe(false) // 7 PM
    })
  })

  describe('getWeatherIconKey', () => {
    const dayTimestamp = Math.floor(
      new Date('2024-01-15T12:00:00Z').getTime() / 1000,
    )
    const nightTimestamp = Math.floor(
      new Date('2024-01-15T22:00:00Z').getTime() / 1000,
    )

    test('should return correct icon for weather conditions', () => {
      expect(getWeatherIconKey(200, dayTimestamp, 'UTC')).toBe('thunderstorm')
      expect(getWeatherIconKey(300, dayTimestamp, 'UTC')).toBe('drizzle')
      expect(getWeatherIconKey(500, dayTimestamp, 'UTC')).toBe('rain')
      expect(getWeatherIconKey(600, dayTimestamp, 'UTC')).toBe('snow')
      expect(getWeatherIconKey(700, dayTimestamp, 'UTC')).toBe('haze')
      expect(getWeatherIconKey(800, dayTimestamp, 'UTC')).toBe('clear')
      expect(getWeatherIconKey(801, dayTimestamp, 'UTC')).toBe(
        'partially-cloudy',
      )
      expect(getWeatherIconKey(802, dayTimestamp, 'UTC')).toBe('mostly-cloudy')
    })

    test('should return night variants for supported conditions', () => {
      expect(getWeatherIconKey(800, nightTimestamp, 'UTC')).toBe('clear-night')
      expect(getWeatherIconKey(500, nightTimestamp, 'UTC')).toBe('rain-night')
      expect(getWeatherIconKey(802, nightTimestamp, 'UTC')).toBe(
        'mostly-cloudy-night',
      )
      expect(getWeatherIconKey(801, nightTimestamp, 'UTC')).toBe(
        'partially-cloudy-night',
      )
      expect(getWeatherIconKey(200, nightTimestamp, 'UTC')).toBe(
        'thunderstorm-night',
      )
    })

    test('should return day variants for conditions without night override', () => {
      expect(getWeatherIconKey(300, nightTimestamp, 'UTC')).toBe('drizzle')
      expect(getWeatherIconKey(600, nightTimestamp, 'UTC')).toBe('snow')
      expect(getWeatherIconKey(700, nightTimestamp, 'UTC')).toBe('haze')
    })
  })

  describe('getWeatherIconUrl', () => {
    test('should return correct URL with default icon base', () => {
      expect(getWeatherIconUrl('clear')).toBe('/assets/images/icons/clear.svg')
      expect(getWeatherIconUrl('rain')).toBe('/assets/images/icons/rainy.svg')
      expect(getWeatherIconUrl('clear-night')).toBe(
        '/assets/images/icons/clear-night.svg',
      )
    })

    test('should return correct URL with custom icon base', () => {
      const customBase = '/custom/path'
      expect(getWeatherIconUrl('clear', customBase)).toBe(
        '/custom/path/clear.svg',
      )
      expect(getWeatherIconUrl('rain', customBase)).toBe(
        '/custom/path/rainy.svg',
      )
    })

    test('should return default clear icon for unknown keys', () => {
      expect(getWeatherIconUrl('unknown-icon')).toBe(
        '/assets/images/icons/clear.svg',
      )
      expect(getWeatherIconUrl('invalid', '/custom')).toBe('/custom/clear.svg')
    })
  })

  describe('getCityName', () => {
    beforeEach(() => {
      setupScreenlyMock()
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    test('should return city name from API when API key is available', async () => {
      setupScreenlyMock(
        { location: 'Test Location' },
        { openweathermap_api_key: 'test-api-key' },
      )

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response(
            JSON.stringify([{ name: 'Mountain View', country: 'US' }]),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            },
          )
        }),
      )

      const result = await getCityName(37.39, -122.0812)
      expect(result).toBe('Mountain View, US')
    })

    test('should return metadata location when no API key', async () => {
      setupScreenlyMock({ location: 'San Francisco' }, {})

      const result = await getCityName(37.39, -122.0812)
      expect(result).toBe('San Francisco')
    })

    test('should return metadata location on API error', async () => {
      setupScreenlyMock(
        { location: 'Fallback City' },
        { openweathermap_api_key: 'test-api-key' },
      )

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('Not Found', {
            status: 404,
            statusText: 'Not Found',
          })
        }),
      )

      const result = await getCityName(37.39, -122.0812)
      expect(result).toBe('Fallback City')
    })

    test.each(['null', '{}', '"str"', '123', '[null]'])(
      'should return metadata location when API returns %s with a 200',
      async (body) => {
        setupScreenlyMock(
          { location: 'Fallback City' },
          { openweathermap_api_key: 'test-api-key' },
        )

        vi.stubGlobal(
          'fetch',
          vi.fn(async () => new Response(body, { status: 200 })),
        )

        const result = await getCityName(37.39, -122.0812)
        expect(result).toBe('Fallback City')
      },
    )
  })

  describe('fetchCurrentWeatherData', () => {
    beforeEach(() => {
      setupScreenlyMock({}, { openweathermap_api_key: 'test-api-key' })
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    test('should return rounded temperatures and the weather description', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                cod: 200,
                main: { temp: 20.6, temp_max: 23.4, temp_min: 18.5 },
                weather: [{ id: 800, description: 'clear sky' }],
              }),
              { status: 200 },
            ),
        ),
      )

      const result = await fetchCurrentWeatherData(37.39, -122.08, 'UTC')
      expect(result).toMatchObject({
        temperature: 21,
        tempHigh: 23,
        tempLow: 19,
        weatherId: 800,
        description: 'clear sky',
        unit: 'metric',
      })
    })

    test('should fall back to the temperature when high and low are missing', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                cod: '200',
                main: { temp: 10 },
                weather: [{ id: 500 }],
              }),
              { status: 200 },
            ),
        ),
      )

      const result = await fetchCurrentWeatherData(37.39, -122.08, 'UTC')
      expect(result).toMatchObject({
        temperature: 10,
        tempHigh: 10,
        tempLow: 10,
      })
    })

    test('should return null and log once when the API responds with an error', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status: 401 })),
      )
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const result = await fetchCurrentWeatherData(37.39, -122.08, 'UTC')
      expect(result).toBeNull()
      expect(warn).toHaveBeenCalledOnce()
      expect(warn).toHaveBeenCalledWith(
        'Failed to get weather data:',
        expect.objectContaining({ status: 401 }),
      )
    })

    test.each(['null', '{}', '"str"', '{"cod":200,"main":{}}'])(
      'should return null when the API returns %s with a 200',
      async (body) => {
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => new Response(body, { status: 200 })),
        )

        const result = await fetchCurrentWeatherData(37.39, -122.08, 'UTC')
        expect(result).toBeNull()
      },
    )

    test('should return null without a request when there is no API key', async () => {
      setupScreenlyMock({}, {})
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      const result = await fetchCurrentWeatherData(37.39, -122.08, 'UTC')
      expect(result).toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    })
  })
})
