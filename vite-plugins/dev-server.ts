import type { ViteDevServer, Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'http'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  buildDevServerConfig,
  describeManifestSettings,
  generateMockData,
  readManifest,
  type BaseScreenlyMockData,
} from './screenly-config.ts'
import {
  BodyTooLargeError,
  DEV_SERVER_CONFIG_PATH,
  isSameOriginJsonRequest,
  readBody,
  sendJson,
  validateConfigUpdate,
} from './config-api.ts'
import { writeMockDataOverrides } from './mock-data-file.ts'
import { generateScreenlyObject } from './screenly-js.ts'

type ConfigRequestContext = {
  rootDir: string
  getConfig: () => BaseScreenlyMockData
  refreshConfig: () => void
}

async function handleConfigWrite(
  req: IncomingMessage,
  res: ServerResponse,
  { rootDir, getConfig, refreshConfig }: ConfigRequestContext,
): Promise<void> {
  if (!isSameOriginJsonRequest(req)) {
    sendJson(res, 403, { error: 'Send JSON from the dev server origin.' })
    return
  }

  let body: unknown
  try {
    body = JSON.parse(await readBody(req))
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      sendJson(res, 413, { error: error.message })
      return
    }
    const message =
      error instanceof SyntaxError ? 'Body is not valid JSON.' : String(error)
    sendJson(res, 400, { error: message })
    return
  }

  const allowed = describeManifestSettings(readManifest(rootDir)).map(
    (field) => field.key,
  )
  const result = validateConfigUpdate(body, allowed)
  if ('error' in result) {
    sendJson(res, 400, { error: result.error })
    return
  }

  writeMockDataOverrides(path.resolve(rootDir, 'mock-data.yml'), result.value)
  // The file watcher sends the full reload; refresh the config now so a
  // request that beats it already sees the new values.
  refreshConfig()
  sendJson(res, 200, buildDevServerConfig(rootDir, getConfig()))
}

export function handleConfigRequest(
  req: IncomingMessage,
  res: ServerResponse,
  context: ConfigRequestContext,
): void {
  if (req.method === 'GET') {
    sendJson(
      res,
      200,
      buildDevServerConfig(context.rootDir, context.getConfig()),
    )
    return
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    sendJson(res, 405, { error: 'Method not allowed.' })
    return
  }
  handleConfigWrite(req, res, context).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown error'
    sendJson(res, 500, { error: message })
  })
}

const LIBRARY_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
)

function realPath(dir: string): string {
  try {
    return fs.realpathSync(dir)
  } catch {
    return path.resolve(dir)
  }
}

/**
 * An app imports the library from dist/, which registers <edge-app-devtools>,
 * so the panel must come from the same build. Only the library's own dev
 * server, which imports from src/, loads it from src/.
 */
export function resolveDevToolsEntry(
  rootDir: string,
  libraryRoot: string = LIBRARY_ROOT,
): string | null {
  let entry = path.resolve(
    libraryRoot,
    'dist/components/dev-tools/dev-server-entry.js',
  )
  if (realPath(rootDir) === realPath(libraryRoot)) {
    entry = path.resolve(
      libraryRoot,
      'src/components/dev-tools/dev-server-entry.ts',
    )
  }
  return fs.existsSync(entry) ? entry : null
}

export function devToolsInjectionScript(entry: string): string {
  const importPath = `/@fs/${entry.replace(/\\/g, '/').replace(/^\/+/, '')}`
  return `
import { mountDevServerTools } from ${JSON.stringify(importPath)}
mountDevServerTools()
`
}

export function screenlyDevServer(): Plugin {
  let config: BaseScreenlyMockData
  let rootDir: string
  let warnedMissingEntry = false

  return {
    name: 'screenly-dev-server',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      rootDir = server.config.root

      // Generate initial mock data
      config = generateMockData(rootDir)

      // Watch for changes to screenly.yml and mock-data.yml using Vite's watcher
      const manifestPath = path.resolve(rootDir, 'screenly.yml')
      const mockDataPath = path.resolve(rootDir, 'mock-data.yml')

      const handleConfigFileChange = (file: string) => {
        if (file === manifestPath || file === mockDataPath) {
          config = generateMockData(rootDir, config)
          // Notify connected clients to perform a full reload so they pick up the new mock config
          server.ws.send({ type: 'full-reload', path: '*' })
        }
      }

      server.watcher.add([manifestPath, mockDataPath])
      server.watcher.on('add', handleConfigFileChange)
      server.watcher.on('change', handleConfigFileChange)
      server.watcher.on('unlink', handleConfigFileChange)

      const context: ConfigRequestContext = {
        rootDir,
        getConfig: () => config,
        refreshConfig: () => {
          config = generateMockData(rootDir, config)
        },
      }

      server.middlewares.use((req, res, next) => {
        if (req.url === '/screenly.js?version=1') {
          const screenlyJsContent = generateScreenlyObject(config)

          res.setHeader('Content-Type', 'application/javascript')
          res.end(screenlyJsContent)
          return
        }
        if (req.url?.split('?')[0] === DEV_SERVER_CONFIG_PATH) {
          handleConfigRequest(req, res, context)
          return
        }
        next()
      })
    },
    transformIndexHtml() {
      const entry = resolveDevToolsEntry(rootDir)
      if (!entry) {
        if (!warnedMissingEntry) {
          console.warn('Edge App dev tools not found; skipping the panel.')
          warnedMissingEntry = true
        }
        return []
      }
      return [
        {
          tag: 'script',
          attrs: { type: 'module' },
          children: devToolsInjectionScript(entry),
          injectTo: 'body',
        },
      ]
    },
  }
}
