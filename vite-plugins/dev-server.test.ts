import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'http'
import { Readable } from 'stream'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  devToolsInjectionScript,
  handleConfigRequest,
  resolveDevToolsEntry,
  screenlyDevServer,
} from './dev-server.ts'
import { generateMockData } from './screenly-config.ts'

const MANIFEST = `
settings:
  state:
    type: string
    default_value: all
    title: State
    optional: true
    help_text: Pick a state.
`

type CapturedResponse = { status: number; body: Record<string, unknown> }

function request(
  method: string,
  body?: string,
  headers: Record<string, string> = {},
): IncomingMessage {
  const req = Readable.from(body ? [Buffer.from(body)] : []) as Readable &
    Partial<IncomingMessage>
  req.method = method
  req.url = '/__screenly/config'
  req.headers = { host: 'localhost:5173', ...headers }
  return req as IncomingMessage
}

function response(): {
  res: ServerResponse
  done: Promise<CapturedResponse>
} {
  let resolve!: (value: CapturedResponse) => void
  const done = new Promise<CapturedResponse>((r) => (resolve = r))
  const res = {
    statusCode: 200,
    setHeader: () => res,
    end(chunk: string) {
      resolve({ status: res.statusCode, body: JSON.parse(chunk) })
    },
  }
  return { res: res as unknown as ServerResponse, done }
}

let rootDir: string
let context: Parameters<typeof handleConfigRequest>[2]

function useAppDir() {
  beforeEach(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-app-'))
    fs.writeFileSync(path.join(rootDir, 'screenly.yml'), MANIFEST)
    let config = generateMockData(rootDir)
    context = {
      rootDir,
      getConfig: () => config,
      refreshConfig: () => {
        config = generateMockData(rootDir, config)
      },
    }
  })

  afterEach(() => {
    fs.rmSync(rootDir, { recursive: true, force: true })
  })
}

describe('handleConfigRequest', () => {
  useAppDir()

  test('GET returns the manifest fields and current values', async () => {
    const { res, done } = response()
    handleConfigRequest(request('GET'), res, context)
    const { status, body } = await done
    expect(status).toBe(200)
    expect(body.values).toMatchObject({ state: 'all' })
    expect(body.settings).toEqual([
      expect.objectContaining({ key: 'state', input: 'string' }),
    ])
  })

  test('POST writes mock-data.yml and returns the new values', async () => {
    const { res, done } = response()
    handleConfigRequest(
      request('POST', JSON.stringify({ settings: { state: 'Ohio' } }), {
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
      }),
      res,
      context,
    )
    const { status, body } = await done
    expect(status).toBe(200)
    expect(body.values).toMatchObject({ state: 'Ohio' })
    expect(fs.readFileSync(path.join(rootDir, 'mock-data.yml'), 'utf8')).toBe(
      'settings:\n  state: Ohio\n',
    )
  })
})

describe('handleConfigRequest refusals', () => {
  useAppDir()

  test.each([
    ['a form post', { 'content-type': 'text/plain' }],
    [
      'a client without an Origin header',
      { 'content-type': 'application/json' },
    ],
    [
      'another origin',
      { 'content-type': 'application/json', origin: 'https://example.com' },
    ],
  ])('POST from %s is refused', async (_name, headers) => {
    const { res, done } = response()
    handleConfigRequest(
      request('POST', JSON.stringify({ settings: { state: 'Ohio' } }), headers),
      res,
      context,
    )
    expect((await done).status).toBe(403)
    expect(fs.existsSync(path.join(rootDir, 'mock-data.yml'))).toBe(false)
  })

  test('POST with an unknown setting is a 400', async () => {
    const { res, done } = response()
    handleConfigRequest(
      request('POST', JSON.stringify({ settings: { theme: 'dark' } }), {
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
      }),
      res,
      context,
    )
    expect(await done).toEqual({
      status: 400,
      body: { error: 'Unknown setting: theme.' },
    })
  })

  test('other methods are a 405', async () => {
    const { res, done } = response()
    handleConfigRequest(request('DELETE'), res, context)
    expect((await done).status).toBe(405)
  })
})

describe('resolveDevToolsEntry', () => {
  let libraryRoot: string
  const srcEntry = () =>
    path.join(libraryRoot, 'src/components/dev-tools/dev-server-entry.ts')
  const distEntry = () =>
    path.join(libraryRoot, 'dist/components/dev-tools/dev-server-entry.js')

  beforeEach(() => {
    libraryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-apps-lib-'))
    for (const entry of [srcEntry(), distEntry()]) {
      fs.mkdirSync(path.dirname(entry), { recursive: true })
      fs.writeFileSync(entry, '')
    }
  })

  afterEach(() => {
    fs.rmSync(libraryRoot, { recursive: true, force: true })
  })

  test('when an app is served, should load the entry from dist', () => {
    expect(resolveDevToolsEntry('/apps/clock', libraryRoot)).toBe(distEntry())
  })

  test('when the library itself is served, should load the entry from src', () => {
    expect(resolveDevToolsEntry(libraryRoot, libraryRoot)).toBe(srcEntry())
  })

  test('when dist has not been built, should return null', () => {
    fs.rmSync(path.join(libraryRoot, 'dist'), { recursive: true })
    expect(resolveDevToolsEntry('/apps/clock', libraryRoot)).toBeNull()
  })
})

describe('screenlyDevServer', () => {
  test('only runs in the dev server', () => {
    expect(screenlyDevServer().apply).toBe('serve')
  })

  test('injects the dev tools into the page', () => {
    const libraryRoot = path.resolve(__dirname, '..')
    const plugin = screenlyDevServer()
    const configureServer = plugin.configureServer as (server: unknown) => void
    configureServer({
      config: { root: libraryRoot },
      watcher: { add: () => {}, on: () => {} },
      middlewares: { use: () => {} },
      ws: { send: () => {} },
    })
    const hook = plugin.transformIndexHtml as () => unknown[]
    expect(hook()).toEqual([
      {
        tag: 'script',
        attrs: { type: 'module' },
        children: devToolsInjectionScript(
          resolveDevToolsEntry(libraryRoot) as string,
        ),
        injectTo: 'body',
      },
    ])
  })

  test('the injected script mounts the panel from the dev-only entry', () => {
    const script = devToolsInjectionScript('/lib/dev-server-entry.ts')
    expect(script).toContain(
      'import { mountDevServerTools } from "/@fs/lib/dev-server-entry.ts"',
    )
    expect(script).toContain('mountDevServerTools()')
  })
})
