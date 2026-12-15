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
  trailingComments: string
}

/**
 * yaml writes a comment that ends the file after one blank line, whatever the
 * file had, so keep the file's own text after the last value.
 */
function trailingComments(doc: YAML.Document, source: string): string {
  const end = doc.contents?.range?.[1]
  if (!doc.comment || end === undefined || doc.directives?.docEnd) return ''
  return source.slice(end).replace(/\r/g, '')
}

/**
 * yaml drops the blank lines before a comment that ends a nested map or list,
 * but writes them back if the comment starts with them.
 */
function keepBlankLinesBeforeComments(
  doc: YAML.Document,
  source: string,
): void {
  const keep = (node: YAML.YAMLMap | YAML.YAMLSeq) => {
    if (!node.comment || !node.range) return
    const blankLines = /^(?:\r?\n)*/.exec(
      source.slice(node.range[1], node.range[2]),
    )![0]
    node.comment = blankLines.replace(/\r/g, '') + node.comment
  }
  YAML.visit(doc, {
    Map: (_key, node) => keep(node),
    Seq: (_key, node) => keep(node),
  })
}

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
  let eol = '\n'
  if (source.includes('\r\n')) eol = '\r\n'
  let ending = '\n'
  if (source !== '') ending = /(?:\r?\n)*$/.exec(source)![0]
  return {
    options: {
      indent: indent ?? 2,
      indentSeq: indentSeq ?? true,
      flowCollectionPadding: flowCollectionPadding ?? false,
      lineWidth: 0,
    },
    eol,
    ending,
    trailingComments: trailingComments(doc, source),
  }
}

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
  if (layout.trailingComments) doc.comment = null
  const text = doc.toString(layout.options) + layout.trailingComments
  let ended = text
  if (!endsWithBlockValue(doc)) {
    ended = text.replace(/\n+$/, '') + layout.ending.replace(/\r/g, '')
  }
  return ended.split('\n').join(layout.eol)
}

function unanchoredCopy(node: YAML.Node): YAML.Node {
  const copy = node.clone() as YAML.Node
  copy.anchor = undefined
  return copy
}

function detachAliases(doc: YAML.Document, node: YAML.Node): void {
  const anchor = node.anchor
  if (!anchor) return
  YAML.visit(doc, {
    Alias(_key, alias) {
      if (alias.source !== anchor) return undefined
      return unanchoredCopy(node)
    },
  })
  node.anchor = undefined
}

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
  if (value.includes('\n') && value.trim() === '') {
    node.type = 'QUOTE_DOUBLE'
    return
  }
  const quoted = node.type === 'QUOTE_SINGLE' || node.type === 'QUOTE_DOUBLE'
  if (!quoted && needsQuotes(value)) node.type = 'QUOTE_SINGLE'
}

function asText(value: unknown): unknown {
  if (typeof value === 'number') return String(value)
  return value
}

function toNode(doc: YAML.Document, value: unknown): YAML.Node {
  if (Array.isArray(value)) {
    const seq = new YAML.YAMLSeq(doc.schema)
    seq.items = value.map((item) => toNode(doc, item))
    return seq
  }
  const node = doc.createNode(asText(value)) as YAML.Scalar
  setStringStyle(node, value)
  return node
}

function setScalar(node: YAML.Scalar, value: unknown): void {
  node.value = asText(value)
  // yaml would write the new string as the type of a tag like !!int.
  if (node.tag !== 'tag:yaml.org,2002:str') node.tag = undefined
  // A | or > block drops a value's spaces: a value without a line break loses
  // its block style here, and setStringStyle quotes one of only spaces.
  const isBlock = node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED'
  if (isBlock && !String(value).includes('\n')) node.type = undefined
  setStringStyle(node, value)
}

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

function detachSection(doc: YAML.Document, section: string): void {
  const node = doc.get(section, true)
  if (!YAML.isAlias(node)) {
    if (YAML.isNode(node)) detachAliases(doc, node)
    return
  }
  const source = node.resolve(doc)
  if (YAML.isNode(source)) doc.set(section, unanchoredCopy(source))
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
  try {
    return doc.toJS() as Record<string, unknown>
  } catch (error) {
    // toJS refuses a file whose aliases would expand without bound.
    console.warn(
      `mock-data.yml could not be read: ${yamlErrorReason(error)}. Keeping config without mock-data overrides.`,
    )
    return null
  }
}

export function writeMockDataOverrides(
  mockDataPath: string,
  update: DevServerConfigUpdate,
): void {
  const hasChanges = Object.values(update).some(
    (values) => values && Object.keys(values).length > 0,
  )
  if (!hasChanges) return

  let source = ''
  if (fs.existsSync(mockDataPath)) {
    source = fs.readFileSync(mockDataPath, 'utf8')
  }
  // The BOM would shift every column on the first line.
  let bom = ''
  if (source.startsWith('\uFEFF')) {
    bom = '\uFEFF'
    source = source.slice(1)
  }
  const doc = parseMockData(source)
  if (doc.errors.length > 0) throw new Error(invalidYamlMessage(doc))
  const layout = detectLayout(doc, source)
  keepBlankLinesBeforeComments(doc, source)
  if (doc.contents === null) {
    doc.contents = doc.createNode({})
  } else if (!YAML.isMap(doc.contents)) {
    throw new Error('mock-data.yml must be a map with settings and metadata.')
  }

  for (const [section, values] of Object.entries(update)) {
    if (!values) continue
    detachSection(doc, section)
    const node = doc.get(section, true)
    if (!YAML.isMap(node)) {
      doc.set(section, withComments(node, doc.createNode({}) as YAML.Node))
    }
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

  fs.writeFileSync(mockDataPath, bom + formatDocument(doc, layout))
}
