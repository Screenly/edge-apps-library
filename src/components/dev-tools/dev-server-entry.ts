/**
 * Loaded only by the Vite dev server (`edge-apps-scripts dev`), never by an
 * app's own code, so the settings panel stays out of production bundles.
 */
import './dev-tools.js'
import type { EdgeAppDevToolsElement } from './dev-tools.js'
import { DevServerPanel } from './dev-server-panel.js'

export function mountDevServerTools(): EdgeAppDevToolsElement {
  const devTools =
    document.querySelector<EdgeAppDevToolsElement>('edge-app-devtools') ??
    document.body.appendChild(
      Object.assign(
        document.createElement('edge-app-devtools') as EdgeAppDevToolsElement,
        { collapsedByDefault: true },
      ),
    )
  // Inside a scaled container the fixed overlay would scale and move with the
  // app, so keep a reused element directly under <body>.
  if (devTools.parentElement !== document.body) {
    document.body.appendChild(devTools)
  }
  devTools.attachSection(new DevServerPanel())
  devTools.setAttribute('dev-server', '')

  // Changing the network mode reloads the page, so it's set once here.
  const network = window.__screenlyDevServer?.network ?? 'online'
  let badge: string | null = network
  if (network === 'online') badge = null
  devTools.setBadge(badge)
  return devTools
}
