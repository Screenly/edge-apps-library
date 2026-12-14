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
  if (!devTools.hasSection) {
    devTools.attachSection(
      new DevServerPanel((network) =>
        devTools.setBadge(network === 'online' ? null : network),
      ),
    )
  }
  devTools.setAttribute('dev-server', '')
  return devTools
}
