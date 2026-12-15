import YAML from 'yaml'
import fs from 'fs'
import type { DevServerConfigUpdate } from '../src/components/dev-tools/dev-server-config.ts'
import { yamlErrorReason } from './yaml-error.ts'

function columnAt(source: string, offset: number): number {
  return offset - (source.lastIndexOf('\n', offset - 1) + 1)
}

type Layout = {
  options: YAML.ToStringOptions
  eol: string
  ending: string
}

/**
 * Read the file's layout from its nodes (indent, list indent, flow padding,
 * line endings, how it ends), so a save rewrites only the values it changes.
 */
function detectLayout(doc: YAML.Document, source: string): Layout {
  let indent: number | undefined
  let indentSeq: boolean | undefined
  let flowCollectionPadding: boolean | undefined
  YAML.visit(doc, {
    Pair(_key, { key, value }) {
      if (!YAML.isScalar(key) || !key.range) return
      if (!YAML.isCollection(value) || !value.range) return
      if (value.items.length === 0) return
      if (value.flow) {
        flowCollectionPadding ??= source[value.range[0] + 1] === ' '
        return
      }
      const depth =
        columnAt(source, value.range[0]) - columnAt(source, key.range[0])
      if (YAML.isMap(value) && depth > 0) indent ??= depth
      if (YAML.isSeq(value)) indentSeq ??= depth > 0
    },
  })
  return {
    options: {
      indent: indent ?? 2,
      indentSeq: indentSeq ?? true,
      flowCollectionPadding: flowCollectionPadding ?? false,
      lineWidth: 0,
    },
    eol: source.includes('\r\n') ? '\r\n' : '\n',
    ending: source === '' ? '\n' : /(?:\r?\n)*$/.exec(source)![0],
  }
}

/** Whether the file ends with a block value whose trailing lines it keeps. */
function endsWithBlockValue(doc: YAML.Document): boolean {
  let last: YAML.Scalar | undefined
  YAML.visit(doc, {
    Scalar(_key, node) {
      last = node
    },
  })
  // yaml writes a value ending in a line break as a | or > block.
  const value: unknown = last?.value
  return typeof value === 'string' && value.endsWith('\n')
}

function formatDocument(doc: YAML.Document, layout: Layout): string {
  let text = doc.toString(layout.options)
  // Trailing lines of a final | or > value belong to it; leave them to yaml.
  if (!endsWithBlockValue(doc)) {
    text = text.replace(/\n+$/, '') + layout.ending.replace(/\r/g, '')
  }
  return text.split('\n').join(layout.eol)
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
  if (typeof value !== 'string') return
  // Only spaces and line breaks: a | or > block would drop the spaces.
  if (value.includes('\n') && value.trim() === '') {
    node.type = 'QUOTE_DOUBLE'
    return
  }
  const quoted = node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE'
  if (!quoted && needsQuotes(value)) node.type = 'QUOTE_SINGLE'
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
  if (!YAML.isMap(node)) {
    doc.set(section, withComments(node, doc.createNode({}) as YAML.Node))
  }
}

/**
 * Carry the comments of a replaced value over, as `settings: # note` keeps
 * its note on a null value. yaml writes it on the line below the key.
 */
function withComments(from: unknown, to: YAML.Node): YAML.Node {
  if (!YAML.isNode(from)) return to
  const notes = [from.commentBefore, from.comment].filter(
    (note): note is string => !!note,
  )
  if (notes.length > 0) to.commentBefore = notes.join('\n')
  return to
}

/**
 * Parse with the failsafe schema, where every value is a string as typed:
 * a device passes settings through untouched, so `02134` stays '02134'.
 */
function parseMockData(source: string): YAML.Document {
  return YAML.parseDocument(source, { schema: 'failsafe' })
}

function invalidYamlMessage(doc: YAML.Document): string {
  return `mock-data.yml is not valid YAML: ${yamlErrorReason(doc.errors[0])}.`
}

export function readMockData(
  mockDataPath: string,
): Record<string, unknown> | null {
  if (!fs.existsSync(mockDataPath)) return null
  const doc = parseMockData(fs.readFileSync(mockDataPath, 'utf8'))
  if (doc.errors.length > 0) {
    console.warn(
      `${invalidYamlMessage(doc)} Keeping config without mock-data overrides.`,
    )
    return null
  }
  if (!YAML.isMap(doc.contents)) return null
  return doc.toJS() as Record<string, unknown>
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
  const doc = parseMockData(source)
  if (doc.errors.length > 0) throw new Error(invalidYamlMessage(doc))
  const layout = detectLayout(doc, source)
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
        doc.setIn([section, key], withComments(existing, toNode(doc, value)))
      }
    }
  }

  fs.writeFileSync(mockDataPath, formatDocument(doc, layout))
}
