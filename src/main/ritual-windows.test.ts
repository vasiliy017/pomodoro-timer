import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Rect {
  x: number
  y: number
  width: number
  height: number
}
interface FakeDisplay {
  id: number
  bounds: Rect
  workArea: Rect
}
type Listener = (...args: unknown[]) => void

const electron = vi.hoisted(() => {
  const created: FakeWindow[] = []
  class FakeWebContents {
    listeners = new Map<string, Listener[]>()
    on(event: string, listener: Listener) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
      return this
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of this.listeners.get(event) ?? []) listener({}, ...args)
    }
  }
  class FakeWindow {
    listeners = new Map<string, Listener[]>()
    webContents = new FakeWebContents()
    destroyed = false
    focused = false
    bounds: Rect
    loadURL = vi.fn(() => Promise.resolve())
    loadFile = vi.fn((..._args: unknown[]) => Promise.resolve())
    show = vi.fn(() => this.assertAlive())
    showInactive = vi.fn(() => this.assertAlive())
    focus = vi.fn()
    destroy = vi.fn(() => {
      this.destroyed = true
      this.emit('closed')
    })
    setIgnoreMouseEvents = vi.fn((_ignore: boolean) => this.assertAlive())
    setBounds = vi.fn((bounds: Rect) => {
      this.assertAlive()
      this.bounds = bounds
    })
    constructor(public options: Record<string, unknown> & Rect) {
      this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height }
      created.push(this)
    }
    assertAlive() {
      if (this.destroyed) throw new Error('Object has been destroyed')
    }
    isDestroyed() {
      return this.destroyed
    }
    isFocused() {
      this.assertAlive()
      return this.focused
    }
    getBounds() {
      this.assertAlive()
      return this.bounds
    }
    on(event: string, listener: Listener) {
      this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
      return this
    }
    once(event: string, listener: Listener) {
      return this.on(event, listener)
    }
    emit(event: string) {
      for (const listener of this.listeners.get(event) ?? []) listener({})
    }
  }

  const screenListeners = new Map<string, Listener[]>()
  const screen = {
    getCursorScreenPoint: vi.fn(() => ({ x: 10, y: 10 })),
    getDisplayNearestPoint: vi.fn<(point: unknown) => unknown>(),
    getDisplayMatching: vi.fn<(rect: unknown) => unknown>(),
    getPrimaryDisplay: vi.fn<() => unknown>(),
    on(event: string, listener: Listener) {
      screenListeners.set(event, [...(screenListeners.get(event) ?? []), listener])
      return screen
    },
    emit(event: string, ...args: unknown[]) {
      for (const listener of screenListeners.get(event) ?? []) listener({}, ...args)
    },
    forgetListeners: () => screenListeners.clear()
  }
  return { created, FakeWindow, screen, app: { isPackaged: true } }
})

vi.mock('electron', () => ({
  app: electron.app,
  BrowserWindow: electron.FakeWindow,
  screen: electron.screen
}))

const { createRitualWindows, invitationBounds, CLICK_THROUGH_MS, FADE_OUT_MS } =
  await import('./ritual-windows')

const primary: FakeDisplay = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1440, height: 900 },
  workArea: { x: 0, y: 25, width: 1440, height: 875 }
}
const external: FakeDisplay = {
  id: 2,
  bounds: { x: 1440, y: 0, width: 1920, height: 1080 },
  workArea: { x: 1440, y: 0, width: 1920, height: 1080 }
}

const events = {
  onInvitationShown: vi.fn(),
  onSunsetShown: vi.fn(),
  onFailed: vi.fn(),
  onLeft: vi.fn()
}

function windowAt(index: number) {
  const window = electron.created[index]
  if (!window) throw new Error(`no window ${index}`)
  return window
}

/** Opens a stage and lets its page report ready. */
function open(windows: ReturnType<typeof createRitualWindows>, stage: 'invitation' | 'sunset') {
  windows.sync(stage)
  const window = electron.created[electron.created.length - 1]
  window?.emit('ready-to-show')
  return window
}

beforeEach(() => {
  vi.useFakeTimers()
  electron.created.length = 0
  electron.screen.forgetListeners()
  electron.app.isPackaged = true
  electron.screen.getDisplayNearestPoint.mockReturnValue(external)
  electron.screen.getDisplayMatching.mockReturnValue(external)
  electron.screen.getPrimaryDisplay.mockReturnValue(primary)
  for (const fn of Object.values(events)) fn.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('invitationBounds', () => {
  it('places the card bottom centre of the display, also at negative coordinates', () => {
    expect(invitationBounds({ x: 0, y: 25, width: 1440, height: 875 })).toEqual({
      x: 560,
      y: 788,
      width: 320,
      height: 84
    })
    expect(invitationBounds({ x: -1920, y: -200, width: 1920, height: 1080 })).toEqual({
      x: -1120,
      y: 768,
      width: 320,
      height: 84
    })
  })
})

describe('createRitualWindows', () => {
  it('the invitation is a hardened panel on the display with the pointer, shown without focus', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')

    expect(electron.screen.getDisplayNearestPoint).toHaveBeenCalledWith({ x: 10, y: 10 })
    const invitation = windowAt(0)
    expect(invitation.options).toMatchObject({
      type: 'panel',
      acceptFirstMouse: true,
      transparent: true,
      frame: false,
      show: false,
      ...invitationBounds(external.workArea),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    expect(invitation.showInactive).not.toHaveBeenCalled()
    expect(events.onInvitationShown).not.toHaveBeenCalled()

    invitation.emit('ready-to-show')
    expect(invitation.showInactive).toHaveBeenCalledOnce()
    expect(invitation.show).not.toHaveBeenCalled()
    expect(invitation.focus).not.toHaveBeenCalled()
    expect(events.onInvitationShown).toHaveBeenCalledOnce()
  })

  it('only the invitation refuses the keyboard; neither window can be moved or resized', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')
    windows.sync('sunset')

    const fixed = { resizable: false, movable: false, fullscreenable: false, skipTaskbar: true }
    expect(windowAt(0).options).toMatchObject({ ...fixed, focusable: false })
    expect(windowAt(1).options).toMatchObject(fixed)
    expect(windowAt(1).options).not.toHaveProperty('focusable')
  })

  it('each window loads its own view', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')
    windows.sync('sunset')

    expect(windowAt(0).loadFile).toHaveBeenCalledWith(expect.stringContaining('index.html'), {
      query: { view: 'invitation' }
    })
    expect(windowAt(1).loadFile).toHaveBeenCalledWith(expect.stringContaining('index.html'), {
      query: { view: 'sunset' }
    })
  })

  it('the sunset covers the display that holds the invitation and takes the keyboard', () => {
    const windows = createRitualWindows(events)
    const invitation = open(windows, 'invitation')
    const holder: FakeDisplay = {
      ...primary,
      id: 3,
      bounds: { x: 5, y: 6, width: 700, height: 500 }
    }
    electron.screen.getDisplayMatching.mockReturnValue(holder)

    windows.sync('sunset')

    expect(electron.screen.getDisplayMatching).toHaveBeenCalledWith(invitation?.bounds)
    const sunset = windowAt(1)
    expect(sunset.options).toMatchObject({
      type: 'panel',
      transparent: true,
      frame: false,
      show: false,
      ...holder.bounds,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    expect(sunset.options).not.toHaveProperty('acceptFirstMouse')
    expect(sunset.show).not.toHaveBeenCalled()
    expect(events.onSunsetShown).not.toHaveBeenCalled()
    sunset.emit('ready-to-show')
    expect(sunset.show).toHaveBeenCalledOnce()
    expect(events.onSunsetShown).toHaveBeenCalledOnce()
    expect(sunset.showInactive).not.toHaveBeenCalled()
    expect(events.onInvitationShown).toHaveBeenCalledOnce()
  })

  it('the sunset opened without an invitation covers the display with the pointer', () => {
    createRitualWindows(events).sync('sunset')
    expect(windowAt(0).options).toMatchObject(external.bounds)
  })

  it('going from the invitation to the sunset fades the invitation while the sunset opens', () => {
    const windows = createRitualWindows(events)
    const invitation = open(windows, 'invitation')
    windows.sync('sunset')

    expect(electron.created).toHaveLength(2)
    expect(invitation?.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    expect(invitation?.destroy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(FADE_OUT_MS)
    expect(invitation?.destroy).toHaveBeenCalledOnce()
    expect(windowAt(1).destroy).not.toHaveBeenCalled()
  })

  it('syncing the same stage again does nothing', () => {
    const windows = createRitualWindows(events)
    windows.sync('idle')
    windows.sync('invitation')
    windows.sync('invitation')
    expect(electron.created).toHaveLength(1)
    windows.sync('idle')
    windows.sync('idle')
    vi.advanceTimersByTime(FADE_OUT_MS)
    expect(windowAt(0).destroy).toHaveBeenCalledOnce()
  })

  it('a closing window stops catching the mouse at once and is destroyed after the fade', () => {
    const windows = createRitualWindows(events)
    const invitation = open(windows, 'invitation')

    windows.sync('idle')

    expect(invitation?.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    expect(invitation?.destroy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(FADE_OUT_MS - 1)
    expect(invitation?.destroy).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(invitation?.destroy).toHaveBeenCalledOnce()
  })

  it('the old fade does not close a new invitation', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')
    windows.sync('idle')
    windows.sync('invitation')

    vi.advanceTimersByTime(FADE_OUT_MS)

    expect(electron.created).toHaveLength(2)
    expect(windowAt(0).destroy).toHaveBeenCalledOnce()
    expect(windowAt(1).destroy).not.toHaveBeenCalled()
    expect(windowAt(1).setIgnoreMouseEvents).not.toHaveBeenCalled()
  })

  it('a window closed before it was ready is never shown', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')
    windows.sync('idle')

    windowAt(0).emit('ready-to-show')

    expect(windowAt(0).showInactive).not.toHaveBeenCalled()
    expect(events.onInvitationShown).not.toHaveBeenCalled()

    windows.sync('sunset')
    windows.sync('idle')
    windowAt(1).emit('ready-to-show')

    expect(windowAt(1).show).not.toHaveBeenCalled()
    expect(events.onSunsetShown).not.toHaveBeenCalled()
  })

  describe('while the invitation is still almost invisible', () => {
    it('clicks go to the app below, and the card takes them after the delay', () => {
      const invitation = open(createRitualWindows(events), 'invitation')

      expect(invitation?.setIgnoreMouseEvents.mock.calls).toEqual([[true]])
      const [ignored] = invitation?.setIgnoreMouseEvents.mock.invocationCallOrder ?? []
      const [shown] = invitation?.showInactive.mock.invocationCallOrder ?? []
      expect(ignored).toBeLessThan(shown ?? 0)
      expect(events.onInvitationShown).toHaveBeenCalledOnce()

      vi.advanceTimersByTime(CLICK_THROUGH_MS - 1)
      expect(invitation?.setIgnoreMouseEvents).toHaveBeenCalledOnce()
      vi.advanceTimersByTime(1)
      expect(invitation?.setIgnoreMouseEvents.mock.calls).toEqual([[true], [false]])
    })

    it.each(['idle', 'sunset'] as const)(
      'going to %s meanwhile never turns the mouse back on',
      (next) => {
        const windows = createRitualWindows(events)
        const invitation = open(windows, 'invitation')
        vi.advanceTimersByTime(CLICK_THROUGH_MS - 1)

        windows.sync(next)
        expect(vi.getTimerCount()).toBe(1) // the fade's own
        vi.advanceTimersByTime(CLICK_THROUGH_MS + FADE_OUT_MS)

        expect(invitation?.setIgnoreMouseEvents).not.toHaveBeenCalledWith(false)
        expect(invitation?.destroy).toHaveBeenCalledOnce()
      }
    )

    it('closeNow leaves no timer', () => {
      const windows = createRitualWindows(events)
      open(windows, 'invitation')
      expect(vi.getTimerCount()).toBe(1)
      windows.closeNow()
      expect(vi.getTimerCount()).toBe(0)
    })

    it.each([
      ['destroyed from outside', (w: ReturnType<typeof windowAt>) => w.destroy()],
      [
        'lost to a crash',
        (w: ReturnType<typeof windowAt>) => w.webContents.emit('render-process-gone', {})
      ]
    ])('a window %s leaves no timer', (_how, lose) => {
      open(createRitualWindows(events), 'invitation')
      lose(windowAt(0))
      expect(vi.getTimerCount()).toBe(0)
    })

    it('the sunset takes the mouse from the start', () => {
      const sunset = open(createRitualWindows(events), 'sunset')
      expect(sunset?.setIgnoreMouseEvents).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('blur on the open sunset reports onLeft; blur while it fades does not', () => {
    const windows = createRitualWindows(events)
    const sunset = open(windows, 'sunset')

    sunset?.emit('blur')
    expect(events.onLeft).toHaveBeenCalledOnce()

    windows.sync('idle')
    sunset?.emit('blur')
    expect(events.onLeft).toHaveBeenCalledOnce()
  })

  it('blur while the sunset fades does not report even when nothing was reported before', () => {
    const windows = createRitualWindows(events)
    const sunset = open(windows, 'sunset')
    windows.sync('idle')
    sunset?.emit('blur')
    expect(events.onLeft).not.toHaveBeenCalled()
  })

  it('blur on the invitation is not a departure', () => {
    const invitation = open(createRitualWindows(events), 'invitation')
    invitation?.emit('blur')
    expect(events.onLeft).not.toHaveBeenCalled()
  })

  describe.each(['invitation', 'sunset'] as const)('a failing %s window', (stage) => {
    it('reports onFailed and is destroyed at once when its process crashes', () => {
      const window = open(createRitualWindows(events), stage)
      window?.webContents.emit('render-process-gone', { reason: 'crashed' })
      expect(events.onFailed).toHaveBeenCalledOnce()
      expect(window?.destroy).toHaveBeenCalledOnce()
    })

    it('reports onFailed and is destroyed at once when its page fails to load', () => {
      const windows = createRitualWindows(events)
      windows.sync(stage)
      const window = windowAt(0)
      window.webContents.emit('did-fail-load', -6, 'ERR_FILE_NOT_FOUND', 'file:///x', true)
      expect(events.onFailed).toHaveBeenCalledOnce()
      expect(window.destroy).toHaveBeenCalledOnce()
    })

    it('does not open a second window for the same stage afterwards', () => {
      const windows = createRitualWindows(events)
      windows.sync(stage)
      windowAt(0).webContents.emit('render-process-gone', {})
      windows.sync(stage)
      expect(electron.created).toHaveLength(1)
    })
  })

  it('ignores a failed subframe and an aborted load', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')
    const { webContents } = windowAt(0)
    webContents.emit('did-fail-load', -6, 'ERR_FILE_NOT_FOUND', 'file:///x', false)
    webContents.emit('did-fail-load', -3, 'ERR_ABORTED', 'file:///x', true)
    expect(events.onFailed).not.toHaveBeenCalled()
    expect(windowAt(0).destroy).not.toHaveBeenCalled()
  })

  it('a window that is fading out never reports a failure', () => {
    const windows = createRitualWindows(events)
    const invitation = open(windows, 'invitation')
    windows.sync('idle')

    invitation?.webContents.emit('render-process-gone', {})
    invitation?.webContents.emit('did-fail-load', -6, 'ERR_FILE_NOT_FOUND', 'file:///x', true)

    expect(events.onFailed).not.toHaveBeenCalled()
  })

  it('a window that crashes or fails to load while fading is destroyed at once, unreported', () => {
    const windows = createRitualWindows(events)
    const crashed = open(windows, 'invitation')
    windows.sync('idle')
    crashed?.webContents.emit('render-process-gone', {})
    expect(crashed?.destroy).toHaveBeenCalledOnce()

    windows.sync('sunset')
    const unloaded = windowAt(1)
    windows.sync('idle')
    unloaded.webContents.emit('did-fail-load', -6, 'ERR_FILE_NOT_FOUND', 'file:///x', true)
    expect(unloaded.destroy).toHaveBeenCalledOnce()

    expect(events.onFailed).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('a replaced window never reports a failure', () => {
    const windows = createRitualWindows(events)
    const invitation = open(windows, 'invitation')
    windows.sync('sunset')

    invitation?.webContents.emit('render-process-gone', {})

    expect(events.onFailed).not.toHaveBeenCalled()
    expect(invitation?.destroy).toHaveBeenCalledOnce()
    expect(windowAt(1).destroy).not.toHaveBeenCalled()
  })

  describe('the keyboard', () => {
    it.each(['invitation', 'sunset'] as const)(
      'a focused %s is destroyed at once when the stage goes to idle',
      (stage) => {
        const windows = createRitualWindows(events)
        const window = open(windows, stage)
        if (window) window.focused = true

        windows.sync('idle')

        expect(window?.destroy).toHaveBeenCalledOnce()
        expect(vi.getTimerCount()).toBe(0)
      }
    )

    it('an unfocused sunset still fades', () => {
      const windows = createRitualWindows(events)
      const sunset = open(windows, 'sunset')

      windows.sync('idle')

      expect(sunset?.destroy).not.toHaveBeenCalled()
      vi.advanceTimersByTime(FADE_OUT_MS)
      expect(sunset?.destroy).toHaveBeenCalledOnce()
    })

    it('a focused invitation still fades when the sunset takes over', () => {
      const windows = createRitualWindows(events)
      const invitation = open(windows, 'invitation')
      if (invitation) invitation.focused = true

      windows.sync('sunset')

      expect(invitation?.destroy).not.toHaveBeenCalled()
      expect(invitation?.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
      vi.advanceTimersByTime(FADE_OUT_MS)
      expect(invitation?.destroy).toHaveBeenCalledOnce()
    })

    it('a focused invitation that is already fading is destroyed when the stage goes to idle', () => {
      const windows = createRitualWindows(events)
      const invitation = open(windows, 'invitation')
      windows.sync('sunset')
      if (invitation) invitation.focused = true

      windows.sync('idle')

      expect(invitation?.destroy).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(1)
    })

    it('a focused invitation that is still fading is destroyed when the sunset fails', () => {
      const windows = createRitualWindows(events)
      const invitation = open(windows, 'invitation')
      windows.sync('sunset')
      if (invitation) invitation.focused = true

      windowAt(1).webContents.emit('render-process-gone', {})

      expect(events.onFailed).toHaveBeenCalledOnce()
      expect(invitation?.destroy).toHaveBeenCalledOnce()
    })

    it('an unfocused fading window is left to fade when the sunset fails', () => {
      const windows = createRitualWindows(events)
      const invitation = open(windows, 'invitation')
      windows.sync('sunset')

      windowAt(1).webContents.emit('render-process-gone', {})

      expect(invitation?.destroy).not.toHaveBeenCalled()
    })
  })

  it('an invitation destroyed from outside reports onFailed', () => {
    open(createRitualWindows(events), 'invitation')?.destroy()
    expect(events.onFailed).toHaveBeenCalledOnce()
    expect(events.onLeft).not.toHaveBeenCalled()
  })

  it('a sunset destroyed from outside reports onLeft', () => {
    open(createRitualWindows(events), 'sunset')?.destroy()
    expect(events.onLeft).toHaveBeenCalledOnce()
    expect(events.onFailed).not.toHaveBeenCalled()
  })

  it('our own destroy reports nothing', () => {
    const windows = createRitualWindows(events)
    open(windows, 'invitation')
    windows.closeNow()
    open(windows, 'sunset')
    windows.closeNow()
    expect(events.onFailed).not.toHaveBeenCalled()
    expect(events.onLeft).not.toHaveBeenCalled()
  })

  it('syncing after a window was destroyed from outside leaves no stale reference', () => {
    const windows = createRitualWindows(events)
    const invitation = open(windows, 'invitation')
    invitation?.destroy()
    expect(() => windows.sync('idle')).not.toThrow()
    expect(() => windows.closeNow()).not.toThrow()
  })

  describe('when a display goes away', () => {
    it('moves the invitation to the primary display', () => {
      const invitation = open(createRitualWindows(events), 'invitation')

      electron.screen.emit('display-removed', external)

      expect(invitation?.setBounds).toHaveBeenCalledOnce()
      expect(invitation?.setBounds).toHaveBeenCalledWith(invitationBounds(primary.workArea))
      expect(events.onLeft).not.toHaveBeenCalled()
      expect(events.onFailed).not.toHaveBeenCalled()
    })

    it('reports onLeft for the sunset and leaves its bounds alone', () => {
      const sunset = open(createRitualWindows(events), 'sunset')

      electron.screen.emit('display-removed', external)

      expect(events.onLeft).toHaveBeenCalledOnce()
      expect(sunset?.setBounds).not.toHaveBeenCalled()
    })

    it.each(['invitation', 'sunset'] as const)('does nothing for another display (%s)', (stage) => {
      const window = open(createRitualWindows(events), stage)

      electron.screen.emit('display-removed', { ...primary, id: 99 })

      expect(window?.setBounds).not.toHaveBeenCalled()
      expect(events.onLeft).not.toHaveBeenCalled()
    })

    it('keeps following the invitation after it moved', () => {
      const invitation = open(createRitualWindows(events), 'invitation')
      electron.screen.emit('display-removed', external)
      electron.screen.emit('display-removed', primary)
      expect(invitation?.setBounds).toHaveBeenCalledTimes(2)
    })

    it('does not touch a window that is fading out', () => {
      const windows = createRitualWindows(events)
      const invitation = open(windows, 'invitation')
      windows.sync('idle')

      electron.screen.emit('display-removed', external)

      expect(invitation?.setBounds).not.toHaveBeenCalled()
    })

    it('reports a departure of the sunset once', () => {
      const sunset = open(createRitualWindows(events), 'sunset')
      electron.screen.emit('display-removed', external)
      sunset?.emit('blur')
      expect(events.onLeft).toHaveBeenCalledOnce()
    })
  })

  it('closeNow destroys open and fading windows immediately', () => {
    const windows = createRitualWindows(events)
    open(windows, 'invitation')
    windows.sync('sunset')
    windows.sync('idle')
    windows.sync('invitation')
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    windows.closeNow()

    expect(electron.created).toHaveLength(3)
    for (const window of electron.created) expect(window.destroy).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    expect(events.onFailed).not.toHaveBeenCalled()
    expect(events.onLeft).not.toHaveBeenCalled()
  })

  it('after closeNow the same stage opens a fresh window', () => {
    const windows = createRitualWindows(events)
    windows.sync('invitation')
    windows.closeNow()
    windows.sync('invitation')
    expect(electron.created).toHaveLength(2)
  })

  it('loads the dev server URL with the view in development', () => {
    electron.app.isPackaged = false
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173')
    createRitualWindows(events).sync('sunset')
    expect(windowAt(0).loadURL).toHaveBeenCalledWith('http://localhost:5173?view=sunset')
  })
})
