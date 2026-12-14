import type { IncomingMessage, ServerResponse } from 'http'
import YAML from 'yaml'
import fs from 'fs'
import type {
  DevServerConfigUpdate,
  EditableMetadata,
} from '../src/components/dev-tools/dev-server-config.ts'
import { isCoordinates, isPlainObject } from './screenly-config.ts'

// Same value as in src/; the published package doesn't ship src/.
export const DEV_SERVER_CONFIG_PATH = '/__screenly/config'
const MAX_BODY_BYTES = 1024 * 1024

type Validated<T> = { value: T } | { error: string }

function validateSettings(
  settings: unknown,
  allowedSettings: string[],
): Validated<Record<string, string>> {
  if (!isPlainObject(settings))
    return { error: '`settings` must be an object.' }
  const allowed = new Set(allowedSettings)
  const value: Record<string, string> = {}
  for (const [key, setting] of Object.entries(settings)) {
    if (!allowed.has(key)) return { error: `Unknown setting: ${key}.` }
    if (typeof setting !== 'string') {
      return { error: `Setting ${key} must be a string.` }
    }
    value[key] = setting
  }
  return { value }
}

function validateMetadataField(
  key: string,
  value: unknown,
): Validated<unknown> {
  switch (key) {
    case 'location':
    case 'screen_name':
    case 'hostname':
      if (typeof value !== 'string')
        return { error: `${key} must be a string.` }
      return { value }
    case 'coordinates':
      if (!isCoordinates(value)) {
        return { error: 'coordinates must be [latitude, longitude].' }
      }
      return { value }
    case 'tags':
      if (!Array.isArray(value) || !value.every((t) => typeof t === 'string')) {
        return { error: 'tags must be a list of strings.' }
      }
      return { value }
    default:
      return { error: `Unknown metadata field: ${key}.` }
  }
}

function validateMetadata(
  metadata: unknown,
): Validated<Partial<EditableMetadata>> {
  if (!isPlainObject(metadata))
    return { error: '`metadata` must be an object.' }
  for (const [key, value] of Object.entries(metadata)) {
    const result = validateMetadataField(key, value)
    if ('error' in result) return result
  }
  return { value: metadata as Partial<EditableMetadata> }
}

export function validateConfigUpdate(
  body: unknown,
  allowedSettings: string[],
): Validated<DevServerConfigUpdate> {
  if (!isPlainObject(body)) return { error: 'Expected a JSON object.' }
  const { settings, metadata, ...rest } = body
  const unknownKeys = Object.keys(rest)
  if (unknownKeys.length > 0) {
    return { error: `Unknown fields: ${unknownKeys.join(', ')}.` }
  }

  const update: DevServerConfigUpdate = {}
  if (settings !== undefined) {
    const result = validateSettings(settings, allowedSettings)
    if ('error' in result) return result
    update.settings = result.value
  }
  if (metadata !== undefined) {
    const result = validateMetadata(metadata)
    if ('error' in result) return result
    update.metadata = result.value
  }
  return { value: update }
}

/**
 * Whether the file's lists sit deeper than their key (`tags:` then `  - x`).
 * Writing in the file's own style keeps untouched lists as they were.
 */
function indentsSequences(source: string): boolean {
  const match = /^( *)[^\s#-][^\n]*:[ \t]*\n\1( *)- /m.exec(source)
  return match ? match[2].length > 0 : true
}

/**
 * Before editing an anchored node, give each alias of it a copy of the old
 * value, so the edit changes only the key the user edited.
 */
function detachAliases(doc: YAML.Document, node: YAML.Node): void {
  const anchor = node.anchor
  if (!anchor) return
  YAML.visit(doc, {
    Alias(_key, alias) {
      if (alias.source !== anchor) return undefined
      const copy = node.clone() as YAML.Node
      copy.anchor = undefined
      return copy
    },
  })
  node.anchor = undefined
}

/**
 * The file is edited with the failsafe schema, where every value is a string,
 * so untouched values are written back exactly as typed (`0123` stays `0123`).
 * A new string that YAML would read as a number, boolean or null is quoted.
 */
function needsQuotes(value: string): boolean {
  if (value.includes('\n')) return false
  try {
    // Silent: yaml's warnings quote the value, which can be a secret.
    return typeof YAML.parse(value, { logLevel: 'silent' }) !== 'string'
  } catch {
    return true
  }
}

function setStringStyle(node: YAML.Scalar, value: unknown): void {
  const quoted = node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE'
  if (typeof value === 'string' && !quoted && needsQuotes(value)) {
    node.type = 'QUOTE_SINGLE'
  }
}

/** Numbers (coordinates) are written as their digits, without quotes. */
function toNode(doc: YAML.Document, value: unknown): YAML.Node {
  if (Array.isArray(value)) {
    const seq = new YAML.YAMLSeq(doc.schema)
    seq.items = value.map((item) => toNode(doc, item))
    return seq
  }
  const node = doc.createNode(
    typeof value === 'number' ? String(value) : value,
  ) as YAML.Scalar
  setStringStyle(node, value)
  return node
}

/**
 * Update in place to keep the comment on that line. Drop a tag like !!int,
 * or the new string would be written as that type.
 */
function setScalar(node: YAML.Scalar, value: unknown): void {
  // A quoted coordinate ('37.3861', as the CLI writes) stays quoted.
  node.value = typeof value === 'number' ? String(value) : value
  if (node.tag !== 'tag:yaml.org,2002:str') node.tag = undefined
  // A block scalar (| or >) can't hold a one-line value of only spaces, so
  // let yaml pick the style for any value without a line break.
  const isBlock = node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED'
  if (isBlock && !String(value).includes('\n')) node.type = undefined
  setStringStyle(node, value)
}

/** Update a list item by item, keeping its comments and flow or block style. */
function setSeq(
  doc: YAML.Document,
  node: YAML.YAMLSeq,
  values: unknown[],
): void {
  values.forEach((value, index) => {
    const item = node.items[index]
    if (YAML.isNode(item)) detachAliases(doc, item)
    if (YAML.isScalar(item)) setScalar(item, value)
    else if (index < node.items.length) node.items[index] = toNode(doc, value)
    else node.items.push(toNode(doc, value))
  })
  // A removed item may carry an anchor that an alias elsewhere still needs.
  for (const removed of node.items.slice(values.length)) {
    if (YAML.isNode(removed)) detachAliases(doc, removed)
  }
  node.items.splice(values.length)
}

/**
 * The map to edit for a section. An alias (`settings: *base`) becomes a copy
 * of what it points to, and an anchored section gives its aliases a copy, so
 * an edit changes only this section.
 */
function editableSection(doc: YAML.Document, section: string): void {
  let node = doc.get(section, true)
  if (YAML.isAlias(node)) {
    const source = node.resolve(doc)
    node = YAML.isNode(source) ? (source.clone() as YAML.Node) : null
    if (YAML.isNode(node)) node.anchor = undefined
    doc.set(section, node)
  }
  if (YAML.isNode(node)) detachAliases(doc, node)
  if (!YAML.isMap(node)) doc.set(section, doc.createNode({}))
}

export function writeMockDataOverrides(
  mockDataPath: string,
  update: DevServerConfigUpdate,
): void {
  // Nothing to change: don't create the file or trigger a reload.
  const hasChanges = Object.values(update).some(
    (values) => values && Object.keys(values).length > 0,
  )
  if (!hasChanges) return

  const source = fs.existsSync(mockDataPath)
    ? fs.readFileSync(mockDataPath, 'utf8')
    : ''
  const parsed = YAML.parseDocument(source, { schema: 'failsafe' })
  if (parsed.errors.length > 0) {
    throw new Error(
      `mock-data.yml is not valid YAML: ${parsed.errors[0].message}`,
    )
  }
  const doc: YAML.Document = parsed
  if (doc.contents === null) {
    // Empty or comments only: add a map and keep the comments.
    doc.contents = doc.createNode({})
  } else if (!YAML.isMap(doc.contents)) {
    throw new Error('mock-data.yml must be a map with settings and metadata.')
  }

  for (const [section, values] of Object.entries(update)) {
    if (!values) continue
    editableSection(doc, section)
    for (const [key, value] of Object.entries(values)) {
      const existing = doc.getIn([section, key], true)
      if (YAML.isNode(existing)) detachAliases(doc, existing)
      if (YAML.isScalar(existing) && !Array.isArray(value)) {
        setScalar(existing, value)
      } else if (YAML.isSeq(existing) && Array.isArray(value)) {
        setSeq(doc, existing, value)
      } else {
        doc.setIn([section, key], toNode(doc, value))
      }
    }
  }

  fs.writeFileSync(
    mockDataPath,
    doc.toString({
      indentSeq: indentsSequences(source),
      lineWidth: 0,
      flowCollectionPadding: false,
    }),
  )
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

export class BodyTooLargeError extends Error {
  constructor() {
    super('Request body too large.')
  }
}

export function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    const onData = (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        // Drain the rest instead of destroying the socket, so the client
        // still gets the 413.
        req.off('data', onData)
        req.resume()
        reject(new BodyTooLargeError())
        return
      }
      chunks.push(chunk)
    }
    req.on('data', onData)
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * Block cross-site writes: browsers send a preflight for JSON bodies, and a
 * page on another origin can't make its Origin match this server's host.
 * Browsers always send Origin on a POST, so a request without one is refused.
 */
export function isSameOriginJsonRequest(req: IncomingMessage): boolean {
  const contentType = req.headers['content-type'] ?? ''
  if (!contentType.toLowerCase().startsWith('application/json')) return false
  const origin = req.headers.origin
  // HTTP/2, which Vite uses with server.https, sends :authority, not Host.
  const host = req.headers.host ?? req.headers[':authority']
  if (!origin || typeof host !== 'string') return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}
