import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { getCredentials } from './oauth'
import { FetchJsonError } from './http'
import { setupScreenlyMock, resetScreenlyMock } from '../test/mock'

describe('getCredentials', () => {
  beforeEach(() => {
    setupScreenlyMock(
      {},
      {
        screenly_oauth_tokens_url: 'https://oauth.example.com/tokens/',
        screenly_app_auth_token: 'app-token',
      },
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    resetScreenlyMock()
  })

  const respondWith = (body: string, status = 200) => {
    const fetchMock = vi.fn(async () => new Response(body, { status }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  test('returns the token and metadata', async () => {
    const fetchMock = respondWith(
      JSON.stringify({ token: 'abc', metadata: { domain: 'x' }, extra: 1 }),
    )

    await expect(getCredentials()).resolves.toEqual({
      token: 'abc',
      metadata: { domain: 'x' },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'https://oauth.example.com/tokens/access_token/',
      expect.objectContaining({
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer app-token',
        },
      }),
    )
  })

  test('throws FetchJsonError on a non-ok response', async () => {
    respondWith(JSON.stringify({ detail: 'unauthorized' }), 401)

    await expect(getCredentials()).rejects.toBeInstanceOf(FetchJsonError)
  })

  test.each(['{}', '{"token":""}', '{"token":null}', '[]'])(
    'throws when an ok response body is %s',
    async (body) => {
      respondWith(body)

      await expect(getCredentials()).rejects.toThrow(
        'OAuth token endpoint returned no token',
      )
    },
  )

  test('rejects when the body is not valid JSON', async () => {
    respondWith('<html>oops</html>')

    await expect(getCredentials()).rejects.toThrow(SyntaxError)
  })
})
