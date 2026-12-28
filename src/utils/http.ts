/**
 * HTTP Utilities
 * Shared helpers for fetching JSON, so callers don't repeat the checks on
 * `response.ok` and the timeout handling.
 */

/**
 * Requests are aborted after this long, to stay inside the screenshotter's
 * ~10s network-idle budget with time left for a fallback.
 */
const DEFAULT_TIMEOUT_MS = 8000

/**
 * Thrown by `fetchJson` when the response status is outside 200-299. The
 * message leaves out the URL, since some URLs carry an API key.
 */
export class FetchJsonError extends Error {
  constructor(public readonly status: number) {
    super(`Request failed with status ${status}`)
    this.name = 'FetchJsonError'
  }
}

/**
 * Fetch a URL and parse the response body as JSON. The request is aborted
 * after 8 seconds.
 *
 * @param url - URL to request
 * @param init - Standard fetch options, except `signal`
 * @throws {FetchJsonError} If the response status is not ok
 * @throws {DOMException} An `AbortError` if the request times out
 * @throws {SyntaxError} If the response body is not valid JSON
 * @throws {TypeError} On a network error
 */
export async function fetchJson<T>(
  url: string,
  init: Omit<RequestInit, 'signal'> = {},
): Promise<T> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) throw new FetchJsonError(response.status)
    return (await response.json()) as T
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Same as `fetchJson`, but returns `defaultValue` instead of throwing, and
 * logs the error with `console.warn`. A JSON `null` body also returns
 * `defaultValue`.
 *
 * @param url - URL to request
 * @param defaultValue - Value returned when the request fails
 * @param warningMessage - Logged before the error, to say which request
 *   failed
 */
export async function fetchJsonWithDefault<T>(
  url: string,
  defaultValue: T,
  warningMessage: string,
): Promise<T> {
  try {
    const result = await fetchJson<T | null>(url)
    if (result === null) return defaultValue
    return result
  } catch (error) {
    console.warn(warningMessage, error)
    return defaultValue
  }
}
