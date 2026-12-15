export const devToolsStyles = `
  :host {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 9999;
    display: none;
    --bg: rgb(17 17 21 / 0.94);
    --surface: rgb(255 255 255 / 0.05);
    --surface-hover: rgb(255 255 255 / 0.09);
    --border: rgb(255 255 255 / 0.1);
    --border-strong: rgb(255 255 255 / 0.2);
    --text: #f4f4f5;
    --label: #d4d4d8;
    --muted: #a1a1aa;
    --accent: #a78bfa;
    --accent-strong: #7c3aed;
    --success: #4ade80;
    --warning: #fbbf24;
    --danger: #f87171;
    --radius: 8px;
    --mono: ui-monospace, 'SF Mono', 'Cascadia Mono', Menlo, Consolas, monospace;
  }

  :host([hidden]),
  [hidden] {
    display: none !important;
  }

  * {
    box-sizing: border-box;
  }

  .info-panel {
    position: fixed;
    top: 12px;
    right: 12px;
    width: 340px;
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
    display: flex;
    flex-direction: column;
    background: var(--bg);
    -webkit-backdrop-filter: blur(20px) saturate(140%);
    backdrop-filter: blur(20px) saturate(140%);
    border: 1px solid var(--border);
    border-radius: 14px;
    color: var(--text);
    font: 13px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
    pointer-events: auto;
    user-select: none;
    overflow: hidden;
  }

  .info-panel__header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 10px 10px 14px;
    cursor: pointer;
  }

  .info-panel__title {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .badge {
    padding: 1px 7px;
    border-radius: 999px;
    background: rgb(251 191 36 / 0.14);
    color: var(--warning);
    font-size: 11px;
    font-weight: 500;
    white-space: nowrap;
  }

  .info-panel__body {
    overflow-y: auto;
    overscroll-behavior: contain;
    border-top: 1px solid var(--border);
    padding: 12px 14px 0;
    scrollbar-width: thin;
    scrollbar-color: var(--border-strong) transparent;
  }

  .stats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    margin: 0;
  }

  .stats div {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }

  .stats div {
    padding: 6px 10px;
  }

  .stats dt {
    color: var(--muted);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .stats dd {
    margin: 0;
    font-family: var(--mono);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .info-panel__hint {
    margin: 12px 0;
    color: var(--muted);
    font-size: 12px;
  }

  kbd {
    padding: 0 5px;
    border: 1px solid var(--border-strong);
    border-bottom-width: 2px;
    border-radius: 4px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text);
  }

  button {
    font: inherit;
    color: var(--text);
    outline: none;
  }

  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  button {
    height: 30px;
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: 6px;
    background: transparent;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 0.15s, border-color 0.15s;
  }

  button:hover:not(:disabled) { background: var(--surface-hover); }
  button:disabled { cursor: default; opacity: 0.55; }

  .collapse {
    width: 28px;
    height: 28px;
    padding: 0;
    display: grid;
    place-items: center;
    border-color: transparent;
    color: var(--muted);
  }

  .collapse:hover:not(:disabled) { color: var(--text); }
  .collapse svg { transition: transform 0.15s; }
  .collapse[aria-expanded='false'] svg { transform: rotate(180deg); }

  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; }
  }
`
