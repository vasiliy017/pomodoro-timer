import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'
import type { RitualView } from '../shared/ritual'

/** The hardened preferences every window that shows the renderer gets. */
export const rendererWebPreferences: Electron.WebPreferences = {
  preload: join(import.meta.dirname, '../preload/index.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true
}

/**
 * Loads the renderer into a window: the dev server while developing, the built file otherwise.
 * `view` adds `?view=` so the one renderer bundle knows which ritual screen to draw.
 */
export function loadRendererPage(window: BrowserWindow, view?: RitualView): void {
  const devServerUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devServerUrl) {
    void window.loadURL(view ? `${devServerUrl}?view=${view}` : devServerUrl)
    return
  }
  const file = join(import.meta.dirname, '../renderer/index.html')
  if (view) {
    void window.loadFile(file, { query: { view } })
  } else {
    void window.loadFile(file)
  }
}
