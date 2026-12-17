import { BrowserWindow, screen, type Display, type Rectangle } from 'electron'
import type { RitualStage, RitualView } from '../shared/ritual'
import { loadRendererPage, rendererWebPreferences } from './renderer-page'

export interface RitualWindowEvents {
  onInvitationShown(): void
  onSunsetShown(): void
  /** The page of the current ritual window did not load or crashed. */
  onFailed(): void
  /** The sunset lost the keyboard or its display. */
  onLeft(): void
}

export interface RitualWindows {
  /** Opens and closes windows to match the stage. Calling it again with the same stage does nothing. */
  sync(stage: RitualStage): void
  /** Destroys every ritual window at once, without the fade. */
  closeNow(): void
}

/** How long a closing window stays for its page to fade out. Longer than --motion-duration-slow. */
export const FADE_OUT_MS = 800

/**
 * How long a new invitation lets clicks through to the app below. It fades in over
 * --motion-duration-ritual-in, and a click meant for what it covers must not land on a card that
 * can hardly be seen yet.
 */
export const CLICK_THROUGH_MS = 700

const INVITATION_WIDTH = 320
const INVITATION_HEIGHT = 84
/** The gap between the card and the bottom of the work area. */
const INVITATION_MARGIN_BOTTOM = 28
/** Chromium's code for a load that was cancelled, for example by closing the window. */
const ERR_ABORTED = -3

/**
 * The invitation card sits bottom centre of the work area. The window is exactly the card: a
 * transparent margin around it would catch clicks meant for other apps.
 */
export function invitationBounds(workArea: Rectangle): Rectangle {
  return {
    x: Math.round(workArea.x + (workArea.width - INVITATION_WIDTH) / 2),
    y: workArea.y + workArea.height - INVITATION_MARGIN_BOTTOM - INVITATION_HEIGHT,
    width: INVITATION_WIDTH,
    height: INVITATION_HEIGHT
  }
}

interface RitualWindow {
  view: RitualView
  window: BrowserWindow
  displayId: number
  /** The sunset already reported that it was left. */
  left: boolean
  /** Set while a new invitation still lets clicks through. */
  clickTimer?: ReturnType<typeof setTimeout>
  /** Set while the window fades out. */
  destroyTimer?: ReturnType<typeof setTimeout>
}

/**
 * Opens, places and closes the two ritual windows (the invitation and the sunset). It follows the
 * stage it is given and reports what happens to the windows; it holds no ritual rules itself.
 * Only the window of the current stage reports anything: a window that is fading out is on its way
 * out and its events no longer matter.
 */
export function createRitualWindows(events: RitualWindowEvents): RitualWindows {
  let stage: RitualStage = 'idle'
  let current: RitualWindow | null = null
  const fading = new Set<RitualWindow>()
  let watchingDisplays = false

  function sync(next: RitualStage): void {
    if (next === stage) return
    stage = next
    const previous = current
    if (next === 'idle') {
      if (previous) fadeOut(previous)
      releaseKeyboard()
      return
    }
    // The sunset covers the display that holds the invitation; anything else opens where the
    // pointer is. Ask before the invitation starts to fade.
    const display =
      next === 'sunset' && previous?.view === 'invitation' ? displayOf(previous) : cursorDisplay()
    if (previous) fadeOut(previous)
    current = open(next, display)
  }

  function closeNow(): void {
    stage = 'idle'
    const shown = current
    current = null
    if (shown) destroy(shown)
    for (const window of [...fading]) destroy(window)
  }

  function open(view: RitualView, display: Display): RitualWindow {
    watchDisplays()
    const invitation = view === 'invitation'
    const window = new BrowserWindow({
      type: 'panel',
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // Only the invitation sits over another app's window, so only it must take the first click.
      // It must never take the keyboard: `showInactive` covers its appearance, but a mouse press on
      // a focusable window can still give it the keys meant for the user's document.
      ...(invitation && { acceptFirstMouse: true, focusable: false }),
      show: false,
      ...(invitation ? invitationBounds(display.workArea) : display.bounds),
      webPreferences: rendererWebPreferences
    })
    const entry: RitualWindow = { view, window, displayId: display.id, left: false }

    window.once('ready-to-show', () => {
      if (current !== entry) return
      if (invitation) {
        window.setIgnoreMouseEvents(true)
        // `showInactive` keeps the invitation from taking the keyboard away from the user's work.
        window.showInactive()
        entry.clickTimer = setTimeout(() => {
          if (current === entry) window.setIgnoreMouseEvents(false)
        }, CLICK_THROUGH_MS)
        events.onInvitationShown()
      } else {
        window.show()
        events.onSunsetShown()
      }
    })
    if (!invitation) {
      window.on('blur', () => {
        if (current === entry) leave(entry)
      })
    }
    window.on('closed', () => {
      forget(entry)
      // Our own destroy has already dropped the window, so this is somebody else closing it.
      if (current !== entry) return
      current = null
      if (invitation) events.onFailed()
      else leave(entry)
    })
    window.webContents.on('render-process-gone', () => fail(entry))
    window.webContents.on(
      'did-fail-load',
      (_event, errorCode: number, _description: string, _url: string, isMainFrame: boolean) => {
        if (isMainFrame && errorCode !== ERR_ABORTED) fail(entry)
      }
    )

    loadRendererPage(window, view)
    return entry
  }

  /** The window stops catching the mouse now and goes once its page has faded out. */
  function fadeOut(entry: RitualWindow): void {
    current = null
    clearTimeout(entry.clickTimer)
    if (entry.window.isDestroyed()) return
    entry.window.setIgnoreMouseEvents(true)
    fading.add(entry)
    entry.destroyTimer = setTimeout(() => destroy(entry), FADE_OUT_MS)
  }

  /**
   * A fading window still has the keyboard if it had it when it began to fade, and the user's next
   * keystrokes would go to it instead of their document. Ignoring the mouse does not release the
   * keyboard, and dropping focus without closing was not proven on a Mac, so such a window is
   * destroyed at once. A window without focus can fade, and so can the invitation while the sunset
   * takes the keyboard (that path never calls this).
   */
  function releaseKeyboard(): void {
    for (const entry of [...fading]) {
      if (!entry.window.isDestroyed() && entry.window.isFocused()) destroy(entry)
    }
  }

  function fail(entry: RitualWindow): void {
    if (current === entry) {
      current = null
      destroy(entry)
      releaseKeyboard()
      events.onFailed()
    } else if (fading.has(entry)) {
      // Nothing is left to fade: the page is gone. This is not the ritual's failure.
      destroy(entry)
    }
  }

  /** The sunset was left: it reports that once, however many signals say so. */
  function leave(entry: RitualWindow): void {
    if (entry.left) return
    entry.left = true
    events.onLeft()
  }

  function destroy(entry: RitualWindow): void {
    forget(entry)
    if (current === entry) current = null
    if (!entry.window.isDestroyed()) entry.window.destroy()
  }

  function forget(entry: RitualWindow): void {
    clearTimeout(entry.clickTimer)
    clearTimeout(entry.destroyTimer)
    fading.delete(entry)
  }

  function displayOf(entry: RitualWindow): Display {
    return entry.window.isDestroyed()
      ? cursorDisplay()
      : screen.getDisplayMatching(entry.window.getBounds())
  }

  function cursorDisplay(): Display {
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  }

  /** Subscribes once, on first use: `screen` cannot be used before the app is ready. */
  function watchDisplays(): void {
    if (watchingDisplays) return
    watchingDisplays = true
    screen.on('display-removed', (_event, removed) => {
      const entry = current
      if (!entry || entry.displayId !== removed.id) return
      if (entry.view === 'sunset') {
        leave(entry)
        return
      }
      const primary = screen.getPrimaryDisplay()
      entry.displayId = primary.id
      entry.window.setBounds(invitationBounds(primary.workArea))
    })
  }

  return { sync, closeNow }
}
