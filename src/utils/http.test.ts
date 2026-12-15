import { describe, test, expect, afterEach, vi } from 'vitest'
import {
  fetchJson,
  fetchJsonOrDefault,
  FetchJsonError,
  FetchJsonParseError,
  DEFAULT_TIMEOUT_MS,
  redactUrl,
} from './http'

// eslint-disable-next-line max-lines-per-function
describe('http utilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  // eslint-disable-next-line max-lines-per-function
  describe('fetchJson', () => {
    test('should resolve with parsed JSON on a successful response', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response(JSON.stringify({ hello: 'world' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }),
      )

      const data = await fetchJson<{ hello: string }>(
        'https://example.com/data',
      )
      expect(data).toEqual({ hello: 'world' })
    })

    test('should throw a FetchJsonError when the response is not ok', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('Not Found', {
            status: 404,
            statusText: 'Not Found',
          })
        }),
      )

      await expect(fetchJson('https://example.com/missing')).rejects.toThrow(
        FetchJsonError,
      )
    })

    test('should include status, statusText, and url on a thrown FetchJsonError', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('Server Error', {
            status: 500,
            statusText: 'Internal Server Error',
          })
        }),
      )

      try {
        await fetchJson('https://example.com/broken')
        expect.unreachable('fetchJson should have thrown')
      } catch (error) {
        expect(error).toBeInstanceOf(FetchJsonError)
        const fetchError = error as FetchJsonError
        expect(fetchError.status).toBe(500)
        expect(fetchError.statusText).toBe('Internal Server Error')
        expect(fetchError.url).toBe('https://example.com/broken')
      }
    })

    test('should attach the parsed JSON body to a thrown FetchJsonError', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response(JSON.stringify({ message: 'invalid api key' }), {
            status: 401,
          })
        }),
      )

      try {
        await fetchJson('https://example.com/unauthorized')
        expect.unreachable('fetchJson should have thrown')
      } catch (error) {
        expect(error).toBeInstanceOf(FetchJsonError)
        const fetchError = error as FetchJsonError
        expect(fetchError.body).toEqual({ message: 'invalid api key' })
      }
    })

    test('should leave body undefined on a FetchJsonError when the response is not valid JSON', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('Not Found', { status: 404 })
        }),
      )

      try {
        await fetchJson('https://example.com/missing')
        expect.unreachable('fetchJson should have thrown')
      } catch (error) {
        expect(error).toBeInstanceOf(FetchJsonError)
        const fetchError = error as FetchJsonError
        expect(fetchError.body).toBeUndefined()
      }
    })

    test('should throw a FetchJsonParseError when an ok response is not valid JSON', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('<html>not json</html>', { status: 200 })
        }),
      )

      await expect(fetchJson('https://example.com/html')).rejects.toThrow(
        FetchJsonParseError,
      )
    })

    test('should resolve with undefined when an ok response has an empty body', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response(null, { status: 204 })
        }),
      )

      const data = await fetchJson('https://example.com/no-content')
      expect(data).toBeUndefined()
    })

    test('should propagate network errors from fetch', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new Error('Network error'))),
      )

      await expect(fetchJson('https://example.com/data')).rejects.toThrow(
        'Network error',
      )
    })

    test('should abort the request once timeoutMs elapses', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          })
        }),
      )

      await expect(
        fetchJson('https://example.com/slow', { timeoutMs: 10 }),
      ).rejects.toThrow('Aborted')
    })

    test('should apply the default timeout when timeoutMs is omitted', async () => {
      vi.useFakeTimers()
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          })
        }),
      )

      const result = expect(
        fetchJson('https://example.com/slow'),
      ).rejects.toThrow('Aborted')

      await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS)
      await result

      vi.useRealTimers()
    })

    test('should not abort by the default timeout when an explicit timeoutMs overrides it', async () => {
      vi.useFakeTimers()
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response(JSON.stringify({ hello: 'world' }), {
            status: 200,
          })
        }),
      )

      const result = expect(
        fetchJson('https://example.com/data', {
          timeoutMs: DEFAULT_TIMEOUT_MS * 2,
        }),
      ).resolves.toEqual({ hello: 'world' })

      await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS)
      await result

      vi.useRealTimers()
    })

    test('should abort the request when a caller-provided signal aborts, even before timeoutMs elapses', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          })
        }),
      )

      const callerController = new AbortController()
      const result = expect(
        fetchJson('https://example.com/slow', {
          signal: callerController.signal,
          timeoutMs: DEFAULT_TIMEOUT_MS * 2,
        }),
      ).rejects.toThrow('Aborted')

      callerController.abort()
      await result
    })

    test('should abort straight away when the caller signal is already aborted', async () => {
      let fetchSignal: AbortSignal | null | undefined
      vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
          fetchSignal = init?.signal
          return new Response('{}', { status: 200 })
        }),
      )

      const callerController = new AbortController()
      callerController.abort()

      await fetchJson('https://example.com/data', {
        signal: callerController.signal,
      })

      expect(fetchSignal?.aborted).toBe(true)
    })

    test('should combine the caller signal and timeout without AbortSignal.any', async () => {
      vi.stubGlobal('AbortSignal', { ...AbortSignal, any: undefined })
      vi.stubGlobal(
        'fetch',
        vi.fn((_url: string, init?: RequestInit) => {
          return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'))
            })
          })
        }),
      )

      const callerController = new AbortController()
      const result = expect(
        fetchJson('https://example.com/slow', {
          signal: callerController.signal,
        }),
      ).rejects.toThrow('Aborted')

      callerController.abort()
      await result
    })

    test('should stop listening to the caller signal once the request settles', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{}', { status: 200 })),
      )

      const callerController = new AbortController()
      const removeSpy = vi.spyOn(callerController.signal, 'removeEventListener')

      await fetchJson('https://example.com/data', {
        signal: callerController.signal,
      })

      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function))
    })
  })

  // eslint-disable-next-line max-lines-per-function
  describe('fetchJsonOrDefault', () => {
    test('should resolve with parsed JSON on a successful response', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response(JSON.stringify({ hello: 'world' }), {
            status: 200,
          })
        }),
      )

      const data = await fetchJsonOrDefault<{ hello: string } | null>(
        'https://example.com/data',
        null,
      )
      expect(data).toEqual({ hello: 'world' })
    })

    test('should return the fallback and log a warning on a non-ok response', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('Not Found', { status: 404 })
        }),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const data = await fetchJsonOrDefault('https://example.com/missing', [])
      expect(data).toEqual([])
      expect(warnSpy).toHaveBeenCalledTimes(1)
    })

    test('should return the fallback and log a warning when the response is not valid JSON', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          return new Response('<html>not json</html>', { status: 200 })
        }),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const data = await fetchJsonOrDefault('https://example.com/html', [])
      expect(data).toEqual([])
      expect(warnSpy).toHaveBeenCalledWith(
        'Failed to fetch JSON:',
        expect.any(FetchJsonParseError),
      )
    })

    test('should return the fallback on a network error', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new Error('Network error'))),
      )
      vi.spyOn(console, 'warn').mockImplementation(() => {})

      const data = await fetchJsonOrDefault('https://example.com/data', null)
      expect(data).toBeNull()
    })

    test('should return fallback instead of undefined when an ok response has an empty body', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null, { status: 204 })),
      )

      const arrayFallback = await fetchJsonOrDefault<number[]>(
        'https://example.com/no-content',
        [1, 2, 3],
      )
      expect(arrayFallback).toEqual([1, 2, 3])

      const objectFallback = await fetchJsonOrDefault<{ hello: string }>(
        'https://example.com/no-content',
        { hello: 'fallback' },
      )
      expect(objectFallback).toEqual({ hello: 'fallback' })
    })

    test('should use a custom warning message when provided', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Not Found', { status: 404 })),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await fetchJsonOrDefault(
        'https://example.com/missing',
        null,
        {},
        'Custom failure message:',
      )

      expect(warnSpy).toHaveBeenCalledWith(
        'Custom failure message:',
        expect.any(FetchJsonError),
      )
    })

    test('should redact sensitive query params from the URL before logging a FetchJsonError', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Not Found', { status: 404 })),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await fetchJsonOrDefault(
        'https://example.com/missing?appid=super-secret-key',
        null,
      )

      expect(warnSpy).toHaveBeenCalledTimes(1)
      const loggedError = warnSpy.mock.calls[0]?.[1] as FetchJsonError
      expect(loggedError).toBeInstanceOf(FetchJsonError)
      expect(loggedError.url).not.toContain('super-secret-key')
      expect(loggedError.url).toContain('appid=[REDACTED]')
      expect(loggedError.message).not.toContain('super-secret-key')
    })

    test('should redact a relative URL before logging', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('Not Found', { status: 404 })),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await fetchJsonOrDefault('/api/data?token=super-secret', null)

      const loggedError = warnSpy.mock.calls[0]?.[1] as FetchJsonError
      expect(loggedError.url).toBe('/api/data?token=[REDACTED]')
      expect(loggedError.message).not.toContain('super-secret')
    })

    test('should omit the error body when logging a FetchJsonError', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(JSON.stringify({ access_token: 'leaked' }), {
              status: 400,
            }),
        ),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await fetchJsonOrDefault('https://example.com/oauth', null)

      const loggedError = warnSpy.mock.calls[0]?.[1] as FetchJsonError
      expect(loggedError).toBeInstanceOf(FetchJsonError)
      expect(loggedError.status).toBe(400)
      expect(loggedError.body).toBeUndefined()
    })

    test('should omit the body when logging a FetchJsonParseError', async () => {
      const longBody = 'password=hunter2 ' + 'x'.repeat(500)
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(longBody, { status: 200 })),
      )
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await fetchJsonOrDefault('https://example.com/html', null)

      expect(warnSpy).toHaveBeenCalledTimes(1)
      const loggedError = warnSpy.mock.calls[0]?.[1] as FetchJsonParseError
      expect(loggedError).toBeInstanceOf(FetchJsonParseError)
      expect(loggedError.body).toBe(`[${longBody.length} chars omitted]`)
      expect(loggedError.body).not.toContain('hunter2')
    })
  })

  describe('redactUrl', () => {
    test.each([
      [
        'https://api.example.com/x?lat=1&appid=abc&units=metric',
        'https://api.example.com/x?lat=1&appid=[REDACTED]&units=metric',
      ],
      ['/relative?apiKey=abc', '/relative?apiKey=[REDACTED]'],
      [
        'relative/path?Access_Token=abc',
        'relative/path?Access_Token=[REDACTED]',
      ],
      [
        'https://example.com/cb#access_token=abc&state=1',
        'https://example.com/cb#access_token=[REDACTED]&state=1',
      ],
      ['/x?api%5Fkey=abc', '/x?api%5Fkey=[REDACTED]'],
      ['/x?bad%E0key=abc', '/x?bad%E0key=[REDACTED]'],
      ['https://example.com/plain', 'https://example.com/plain'],
      ['/x?flag&lat=1', '/x?flag&lat=1'],
    ])('redacts %s', (input, expected) => {
      expect(redactUrl(input)).toBe(expected)
    })
  })
})
