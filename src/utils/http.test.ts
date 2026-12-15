import { describe, test, expect, afterEach, vi } from 'vitest'
import { fetchJson, fetchJsonWithDefault, FetchJsonError } from './http'

const respondWith = (body: string, status = 200) => {
  const fetchMock = vi.fn(async () => new Response(body, { status }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const neverRespond = () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'))
          })
        }),
    ),
  )
}

// eslint-disable-next-line max-lines-per-function
describe('http utilities', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  // eslint-disable-next-line max-lines-per-function
  describe('fetchJson', () => {
    test('resolves with the parsed JSON body', async () => {
      respondWith(JSON.stringify({ hello: 'world' }))

      await expect(fetchJson('https://example.com/data')).resolves.toEqual({
        hello: 'world',
      })
    })

    test('passes fetch options through, with its own abort signal', async () => {
      const fetchMock = respondWith('{}')

      await fetchJson('https://example.com/data', {
        method: 'POST',
        headers: { Accept: 'application/json' },
      })

      expect(fetchMock).toHaveBeenCalledWith('https://example.com/data', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        signal: expect.any(AbortSignal),
      })
    })

    test('throws FetchJsonError with the status and no URL on a non-ok response', async () => {
      respondWith('{"message":"bad key"}', 401)

      const error = await fetchJson(
        'https://example.com/data?appid=secret',
      ).catch((e: unknown) => e)

      expect(error).toBeInstanceOf(FetchJsonError)
      expect(error).toMatchObject({
        name: 'FetchJsonError',
        status: 401,
        message: 'Request failed with status 401',
      })
      expect(String(error)).not.toContain('secret')
    })

    test('rejects when the body is not valid JSON', async () => {
      respondWith('<html>oops</html>')

      await expect(fetchJson('https://example.com/data')).rejects.toThrow(
        SyntaxError,
      )
    })

    test('rejects on a network error', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
      )

      await expect(fetchJson('https://example.com/data')).rejects.toThrow(
        'Failed to fetch',
      )
    })

    test('aborts the request after 8 seconds', async () => {
      vi.useFakeTimers()
      neverRespond()

      const result = fetchJson('https://example.com/slow')
      const assertion = expect(result).rejects.toThrow('Aborted')

      await vi.advanceTimersByTimeAsync(7999)
      await vi.advanceTimersByTimeAsync(1)
      await assertion
    })

    test('does not abort before 8 seconds', async () => {
      vi.useFakeTimers()
      neverRespond()

      let settled = false
      fetchJson('https://example.com/slow').then(
        () => (settled = true),
        () => (settled = true),
      )

      await vi.advanceTimersByTimeAsync(7999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(settled).toBe(true)
    })

    test('clears the timeout once the request settles', async () => {
      vi.useFakeTimers()
      respondWith('{}')

      await fetchJson('https://example.com/data')

      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('fetchJsonWithDefault', () => {
    test('resolves with the parsed JSON body', async () => {
      respondWith('[1,2]')

      await expect(
        fetchJsonWithDefault('https://example.com/data', [], 'Failed:'),
      ).resolves.toEqual([1, 2])
    })

    test.each([
      ['a non-ok response', () => respondWith('{}', 500)],
      ['an invalid JSON body', () => respondWith('not json')],
      [
        'a network error',
        () =>
          vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
          ),
      ],
    ])(
      'returns the default value and logs a warning on %s',
      async (_case, setup) => {
        setup()
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

        await expect(
          fetchJsonWithDefault('https://example.com/data', ['x'], 'Failed:'),
        ).resolves.toEqual(['x'])
        expect(warn).toHaveBeenCalledOnce()
        expect(warn).toHaveBeenCalledWith('Failed:', expect.any(Error))
      },
    )

    test('returns the default value for a JSON null body without logging', async () => {
      respondWith('null')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await expect(
        fetchJsonWithDefault('https://example.com/data', ['x'], 'Failed:'),
      ).resolves.toEqual(['x'])
      expect(warn).not.toHaveBeenCalled()
    })

    test('returns the default value when the request times out', async () => {
      vi.useFakeTimers()
      neverRespond()
      vi.spyOn(console, 'warn').mockImplementation(() => {})

      const result = fetchJsonWithDefault(
        'https://example.com/slow',
        'default',
        'Failed:',
      )
      await vi.advanceTimersByTimeAsync(8000)

      await expect(result).resolves.toBe('default')
    })
  })
})
