import { describe, test, expect } from 'vitest'
import { isSensitiveKey } from './redaction'

describe('isSensitiveKey', () => {
  test('matches the default patterns case-insensitively', () => {
    expect(isSensitiveKey('Access_Token')).toBe(true)
    expect(isSensitiveKey('CLIENT_SECRET')).toBe(true)
    expect(isSensitiveKey('location')).toBe(false)
  })

  test('matches custom patterns regardless of their case', () => {
    expect(isSensitiveKey('apikey', ['apiKey'])).toBe(true)
    expect(isSensitiveKey('APIKEY', ['ApiKey'])).toBe(true)
    expect(isSensitiveKey('lat', ['apiKey'])).toBe(false)
  })
})
