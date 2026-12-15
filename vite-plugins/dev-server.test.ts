import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import type { IncomingMessage, ServerResponse } from 'http'
import { Readable } from 'stream'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  devToolsInjectionScript,
  handleConfigRequest,
  resolveDevToolsEntry,
  screenlyDevServer,
} from './dev-server.ts'
import { defaultScreenlyConfig, generateMockData } from './screenly-config.ts'
import type {
  DevServerConfig,
  DevServerSettingField,
} from '../src/components/dev-tools/dev-server-config.ts'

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

const STATE_FIELD: DevServerSettingField = {
  key: 'state',
  title: 'State',
  type: 'string',
  input: 'string',
  default_value: 'all',
  optional: true,
  is_global: false,
  help_text: 'Pick a state.',
  advanced: false,
}

function expectedConfig(values: Record<string, string>): DevServerConfig {
  return {
    ready_signal: false,
    settings: [STATE_FIELD],
    values: { ...defaultScreenlyConfig.settings, ...values },
    metadata: defaultScreenlyConfig.metadata,
  }
}

const JSON_FROM_DEV_SERVER = {
  'content-type': 'application/json',
  origin: 'http://localhost:5173',
}

describe('dev-server', () => {
  describe('handleConfigRequest', () => {
    let rootDir: string
    let context: Parameters<typeof handleConfigRequest>[2]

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

    it('when the method is GET, should return the manifest fields and current values', async () => {
      const { res, done } = response()

      handleConfigRequest(request('GET'), res, context)

      expect(await done).toEqual({
        status: 200,
        body: expectedConfig({ state: 'all' }),
      })
    })

    it('when a valid POST arrives, should write mock-data.yml', async () => {
      const { res, done } = response()

      handleConfigRequest(
        request(
          'POST',
          JSON.stringify({ settings: { state: 'Ohio' } }),
          JSON_FROM_DEV_SERVER,
        ),
        res,
        context,
      )
      await done

      expect(fs.readFileSync(path.join(rootDir, 'mock-data.yml'), 'utf8')).toBe(
        'settings:\n  state: Ohio\n',
      )
    })

    it('when a valid POST arrives, should return the new values', async () => {
      const { res, done } = response()

      handleConfigRequest(
        request(
          'POST',
          JSON.stringify({ settings: { state: 'Ohio' } }),
          JSON_FROM_DEV_SERVER,
        ),
        res,
        context,
      )

      expect(await done).toEqual({
        status: 200,
        body: expectedConfig({ state: 'Ohio' }),
      })
    })

    const refusedPosts = [
      ['is form post', { 'content-type': 'text/plain' }],
      ['has no Origin header', { 'content-type': 'application/json' }],
      [
        'comes from another origin',
        { 'content-type': 'application/json', origin: 'https://example.com' },
      ],
    ] as const

    function postFrom(headers: Record<string, string>) {
      const { res, done } = response()
      handleConfigRequest(
        request(
          'POST',
          JSON.stringify({ settings: { state: 'Ohio' } }),
          headers,
        ),
        res,
        context,
      )
      return done
    }

    it.each(refusedPosts)(
      'when POST %s, should refuse it with 403',
      async (_case, headers) => {
        expect(await postFrom(headers)).toEqual({
          status: 403,
          body: { error: 'Send JSON from the dev server origin.' },
        })
      },
    )

    it.each(refusedPosts)(
      'when POST %s, should not write mock-data.yml',
      async (_case, headers) => {
        await postFrom(headers)

        expect(fs.existsSync(path.join(rootDir, 'mock-data.yml'))).toBe(false)
      },
    )

    it('when an HTTP/2 POST comes from the dev server origin, should accept it', async () => {
      const { res, done } = response()
      const req = request(
        'POST',
        JSON.stringify({ settings: { state: 'Ohio' } }),
      )
      req.headers = {
        ...JSON_FROM_DEV_SERVER,
        origin: 'https://localhost:5173',
        ':authority': 'localhost:5173',
      }

      handleConfigRequest(req, res, context)

      expect(await done).toEqual({
        status: 200,
        body: expectedConfig({ state: 'Ohio' }),
      })
    })

    it('when a POST has an unknown setting, should refuse it with a 400', async () => {
      const { res, done } = response()

      handleConfigRequest(
        request(
          'POST',
          JSON.stringify({ settings: { theme: 'dark' } }),
          JSON_FROM_DEV_SERVER,
        ),
        res,
        context,
      )

      expect(await done).toEqual({
        status: 400,
        body: { error: 'Unknown setting: theme.' },
      })
    })

    it('when a POST body is over 1 MiB, should refuse it with a 413', async () => {
      const { res, done } = response()

      handleConfigRequest(
        request('POST', 'x'.repeat(1024 * 1024 + 1), JSON_FROM_DEV_SERVER),
        res,
        context,
      )

      expect(await done).toEqual({
        status: 413,
        body: { error: 'Request body too large.' },
      })
    })

    it('when the method is not GET or POST, should return a 405', async () => {
      const { res, done } = response()

      handleConfigRequest(request('DELETE'), res, context)

      expect(await done).toEqual({
        status: 405,
        body: { error: 'Method not allowed.' },
      })
    })
  })

  describe('resolveDevToolsEntry', () => {
    let libraryRoot: string
    let appRoot: string
    const srcEntry = () =>
      path.join(libraryRoot, 'src/components/dev-tools/dev-server-entry.ts')
    const distEntry = () =>
      path.join(libraryRoot, 'dist/components/dev-tools/dev-server-entry.js')

    beforeEach(() => {
      libraryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-apps-lib-'))
      appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-app-'))
      for (const entry of [srcEntry(), distEntry()]) {
        fs.mkdirSync(path.dirname(entry), { recursive: true })
        fs.writeFileSync(entry, '')
      }
    })

    afterEach(() => {
      fs.rmSync(libraryRoot, { recursive: true, force: true })
      fs.rmSync(appRoot, { recursive: true, force: true })
    })

    it('when an app is served, should load the entry from dist', () => {
      expect(resolveDevToolsEntry(appRoot, libraryRoot)).toBe(distEntry())
    })

    it('when the library itself is served, should load the entry from src', () => {
      expect(resolveDevToolsEntry(libraryRoot, libraryRoot)).toBe(srcEntry())
    })

    it('when the library is served through a symlink, should still load the entry from src', () => {
      const link = path.join(appRoot, 'library')
      fs.symlinkSync(libraryRoot, link)

      expect(resolveDevToolsEntry(link, libraryRoot)).toBe(srcEntry())
    })

    it('when dist has not been built, should return null', () => {
      fs.rmSync(path.join(libraryRoot, 'dist'), { recursive: true })

      expect(resolveDevToolsEntry(appRoot, libraryRoot)).toBeNull()
    })
  })

  describe('devToolsInjectionScript', () => {
    it('when given an entry path, should import and run mountDevServerTools from it', () => {
      const script = devToolsInjectionScript('/lib/dev-server-entry.ts')

      expect(script).toBe(`
import { mountDevServerTools } from "/@fs/lib/dev-server-entry.ts"
mountDevServerTools()
`)
    })
  })

  describe('screenlyDevServer', () => {
    const libraryRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
    )

    function startPlugin(root: string): () => unknown[] {
      const plugin = screenlyDevServer()
      const configureServer = plugin.configureServer as (
        server: unknown,
      ) => void
      configureServer({
        config: { root },
        watcher: { add: () => {}, on: () => {} },
        middlewares: { use: () => {} },
        ws: { send: () => {} },
      })
      return plugin.transformIndexHtml as () => unknown[]
    }

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('when created, should apply only to dev server', () => {
      expect(screenlyDevServer().apply).toBe('serve')
    })

    it('when a page is served, should inject the dev tools script', () => {
      const transformIndexHtml = startPlugin(libraryRoot)

      expect(transformIndexHtml()).toEqual([
        {
          tag: 'script',
          attrs: { type: 'module' },
          children: `
import { mountDevServerTools } from "/@fs${libraryRoot}/src/components/dev-tools/dev-server-entry.ts"
mountDevServerTools()
`,
          injectTo: 'body',
        },
      ])
    })

    describe('when dev tools build is missing', () => {
      let transformIndexHtml: () => unknown[]
      let warn: ReturnType<typeof vi.spyOn>

      beforeEach(() => {
        transformIndexHtml = startPlugin(libraryRoot)
        const entry = path.join(
          libraryRoot,
          'src/components/dev-tools/dev-server-entry.ts',
        )
        const existsSync = fs.existsSync
        vi.spyOn(fs, 'existsSync').mockImplementation(
          (file) => file !== entry && existsSync(file),
        )
        warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      })

      it('should inject nothing', () => {
        expect(transformIndexHtml()).toEqual([])
      })

      it('should warn only once', () => {
        transformIndexHtml()
        transformIndexHtml()

        expect(warn.mock.calls).toEqual([
          ['Edge App dev tools not found; skipping the panel.'],
        ])
      })
    })
  })
})
