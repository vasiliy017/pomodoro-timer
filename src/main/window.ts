import { BrowserWindow } from 'electron'
import { loadRendererPage, rendererWebPreferences } from './renderer-page'

export interface TimerWindow {
  window: BrowserWindow
  /** The one reopen path: Dock, notification click and second launch all call it. */
  show(): void
  /** Lets the next `close` really close the window (a quit the quit guard let through). */
  allowClose(): void
}

/**
 * The single timer window (ADR-0009). Closing it only hides it, so there is never a second
 * timer window and reopening is instant.
 */
export function createTimerWindow(): TimerWindow {
  const window = new BrowserWindow({
    width: 420,
    height: 560,
    fullscreenable: false,
    show: false,
    title: 'Pomodoro Timer',
    webPreferences: rendererWebPreferences
  })
  let closable = false

  window.once('ready-to-show', () => window.show())
  window.on('close', (event) => {
    if (closable) return
    event.preventDefault()
    window.hide()
  })

  loadRendererPage(window)

  return {
    window,
    show() {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    },
    allowClose() {
      closable = true
    }
  }
}
