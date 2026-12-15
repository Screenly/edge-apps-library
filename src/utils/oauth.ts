import { fetchJson } from './http.js'

const TOKEN_REFRESH_INTERVAL_SEC = 30 * 60

/**
 * Starts a background loop that calls `onRefresh` every 30 minutes, with
 * exponential back-off on failure (up to ~128 minutes between retries).
 * Stops retrying after 7 consecutive failures.
 */
export const initTokenRefreshLoop = (onRefresh: () => Promise<void>): void => {
  let errorStep = 0
  const initErrorDelaySec = 15
  const maxErrorStep = 7

  const run = async () => {
    let nextTimeout = TOKEN_REFRESH_INTERVAL_SEC
    try {
      await onRefresh()
      errorStep = 0
    } catch {
      nextTimeout = Math.min(
        initErrorDelaySec * Math.pow(2, errorStep),
        nextTimeout,
      )
      if (errorStep >= maxErrorStep) return
      errorStep++
    }
    setTimeout(run, nextTimeout * 1000)
  }

  setTimeout(run, TOKEN_REFRESH_INTERVAL_SEC * 1000)
}

/**
 * Retrieves credentials from the Screenly OAuth service
 * @param tokenType The token endpoint type (default: 'access_token')
 * @returns An object containing the token and optional metadata from the OAuth provider
 * @throws {FetchJsonError} If the OAuth service responds with a non-ok status
 * @throws {Error} If the OAuth service responds with an ok body that has no
 *   non-empty string `token`
 */
export const getCredentials = async (
  tokenType: string = 'access_token',
): Promise<{ token: string; metadata?: Record<string, unknown> }> => {
  const result = await fetchJson<unknown>(
    screenly.settings.screenly_oauth_tokens_url + tokenType + '/',
    {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${screenly.settings.screenly_app_auth_token}`,
      },
    },
  )

  const { token, metadata } = isRecord(result) ? result : {}
  if (typeof token !== 'string' || token === '') {
    throw new Error('OAuth token endpoint returned no token')
  }

  return { token, metadata: isRecord(metadata) ? metadata : undefined }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
