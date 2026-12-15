/**
 * Redaction helpers shared by `sentry.ts` and `http.ts`.
 * Kept free of imports so that using one doesn't pull in the other's
 * dependencies (e.g. `http.ts` must not load the Sentry SDK).
 */

/** Key name fragments treated as sensitive, matched case-insensitively. */
export const SENSITIVE_KEY_PATTERNS = [
  'token',
  'secret',
  'password',
  'credential',
]

export function isSensitiveKey(
  key: string,
  patterns: readonly string[] = SENSITIVE_KEY_PATTERNS,
): boolean {
  const lowerKey = key.toLowerCase()
  return patterns.some((pattern) => lowerKey.includes(pattern.toLowerCase()))
}
