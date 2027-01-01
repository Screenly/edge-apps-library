import * as Sentry from '@sentry/browser'
import type { ErrorEvent } from '@sentry/browser'
import { getHostname } from './metadata.js'
import { getSetting, getSettings, getSettingWithDefault } from './settings.js'

const SENSITIVE_KEY_PATTERNS = [
  'token',
  'secret',
  'password',
  'credential',
  'apikey',
  'api_key',
]

// Matches keys whose last segment is `key`, e.g. `access_key` or `maps-key`,
// without catching unrelated names such as `keyboard_layout` or `monkey`.
const KEY_SUFFIX = /(^|[_-])key$/
// The camelCase equivalent, e.g. `accessKey`. Tested against the original key
// because lowercasing would hide the word boundary.
const CAMEL_KEY_SUFFIX = /[a-z0-9]Key$/

function isSensitiveKey(key: string): boolean {
  const lowerKey = key.toLowerCase()
  return (
    SENSITIVE_KEY_PATTERNS.some((pattern) => lowerKey.includes(pattern)) ||
    KEY_SUFFIX.test(lowerKey) ||
    CAMEL_KEY_SUFFIX.test(key)
  )
}

export function scrubSensitiveData(event: ErrorEvent): ErrorEvent | null {
  const settings = getSettings()
  const secrets = Object.keys(settings)
    .filter(isSensitiveKey)
    .map((key) => settings[key])
    .filter(
      (value): value is string => typeof value === 'string' && value !== '',
    )

  if (secrets.length === 0) {
    return event
  }

  try {
    let serialized = JSON.stringify(event)
    for (const secret of secrets) {
      serialized = serialized.split(secret).join('[REDACTED]')
    }
    return JSON.parse(serialized) as ErrorEvent
  } catch {
    // If the event can't be serialized to scrub it, drop it rather than risk
    // sending an unredacted secret.
    return null
  }
}

export function setupSentry(
  app: string,
  contexts: Record<string, Record<string, unknown>> = {},
): void {
  const dsn = getSetting<string>('sentry_dsn')
  if (!dsn) {
    return
  }
  // Manifests describe enable_analytics as the switch for Sentry and Google
  // Analytics. Only an explicit false (any case, surrounding whitespace
  // ignored) turns it off; a missing or unparseable value keeps the old
  // behaviour.
  if (!getSettingWithDefault<boolean>('enable_analytics', true)) {
    return
  }

  try {
    Sentry.init({
      dsn,
      tracesSampleRate: 0,
      beforeSend: scrubSensitiveData,
    })
    Sentry.setTag('edge_app', app)
    Sentry.setTag('hostname', getHostname())
    Sentry.setUser({ id: getHostname() })
    for (const [name, data] of Object.entries(contexts)) {
      Sentry.setContext(name, data)
    }
  } catch (error) {
    console.error('Sentry init failed', error)
  }
}

export function reportError(
  error: unknown,
  context: Record<string, unknown> = {},
): void {
  Sentry.captureException(error, { extra: context })
}
