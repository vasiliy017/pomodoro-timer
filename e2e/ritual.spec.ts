import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import type { Api } from '../src/shared/ipc'
import type { RitualView } from '../src/shared/ritual'

/** The page global these tests touch (the e2e project has no DOM lib). */
interface PageGlobals {
  api: Api
}

/** What main did at the end of a phase. */
interface PhaseEndRecord {
  windowsOpened: number
  /** The one system signal a test can observe. */
  dockBounces: number
}

/** What these tests record on the main process's `globalThis`. */
interface MainRecords {
  phaseEnd?: PhaseEndRecord
  lastWindowClosedAt?: number
  ritualWindowsWhenAsked?: number[]
}

/** The invitation must be on screen this soon after the focus session's end. */
const INVITATION_BUDGET_MS = 1_000
/** The last ritual window must be gone this soon after the break starts. */
const CLOSE_BUDGET_MS = 2_000
const TEST_TIMER = { focusMs: 1_000 }
const TEST_RITUAL = { sunsetMs: 1_000 }

interface Launched {
  app: ElectronApplication
  window: Page
  close(): Promise<void>
}

// Hosts built on Electron export ELECTRON_RUN_AS_NODE=1, which would start the app as plain Node.
const { ELECTRON_RUN_AS_NODE: _runAsNode, ...hostEnv } = process.env

/** Launches the built app with a short focus session and the given ritual lengths. */
async function launch(ritual: Record<string, number> = TEST_RITUAL): Promise<Launched> {
  const userData = mkdtempSync(join(tmpdir(), 'pomodoro-e2e-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userData}`],
    env: {
      ...hostEnv,
      POMODORO_TEST_TIMER_CONFIG: JSON.stringify(TEST_TIMER),
      POMODORO_TEST_RITUAL_CONFIG: JSON.stringify(ritual)
    } as Record<string, string>
  })
  const window = await app.firstWindow()
  await expect(window.getByRole('heading', { name: 'Focus session 1 of 4' })).toBeVisible()

  return {
    app,
    window,
    async close() {
      // A quit with progress at stake asks first (AC-13): answer Quit so teardown never hangs.
      await app.evaluate(({ dialog }) => {
        dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as never
      })
      await app.close()
      rmSync(userData, { recursive: true, force: true })
    }
  }
}

async function startFocus(window: Page): Promise<void> {
  await window.getByRole('button', { name: 'Start', exact: true }).click()
}

/** Runs `open` and returns the window it opens, which must show the given ritual view. */
async function ritualPage(
  app: ElectronApplication,
  view: RitualView,
  open: () => Promise<void>
): Promise<Page> {
  const [page] = await Promise.all([app.waitForEvent('window', { timeout: 10_000 }), open()])
  await page.waitForURL((url) => url.searchParams.get('view') === view)
  return page
}

/**
 * Lets a focus session end and answers its invitation with a click on the card.
 * Using the Mac during a run takes the focus from the sunset, which closes it and fails the test.
 */
async function openSunset({ app, window }: Launched): Promise<Page> {
  const invitation = await ritualPage(app, 'invitation', () => startFocus(window))
  return ritualPage(app, 'sunset', () =>
    invitation.getByRole('button', { name: 'Focus session complete' }).click()
  )
}

/**
 * Runs an action that makes main destroy the page's window. The window can be gone before
 * Playwright hears back from the press, so an error counts only if the page is still there.
 */
async function closing(page: Page, action: () => Promise<void>): Promise<void> {
  const closed = page.waitForEvent('close')
  await Promise.all([
    closed,
    action().catch((error: unknown) => {
      if (!page.isClosed()) throw error
    })
  ])
}

function ritualWindowCount(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    ({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('view=')).length
  )
}

/** Counts new windows and Dock bounces from now on. */
async function recordPhaseEnd(app: ElectronApplication): Promise<() => Promise<PhaseEndRecord>> {
  await app.evaluate(({ app }) => {
    const record = { windowsOpened: 0, dockBounces: 0 }
    ;(globalThis as MainRecords).phaseEnd = record
    app.on('browser-window-created', () => record.windowsOpened++)
    if (app.dock) app.dock.bounce = () => ++record.dockBounces
  })
  return () => app.evaluate(() => (globalThis as MainRecords).phaseEnd as PhaseEndRecord)
}

/** Notes when each window opened from now on closes; returns the latest of those times. */
async function recordWindowCloses(
  app: ElectronApplication
): Promise<() => Promise<number | undefined>> {
  await app.evaluate(({ app }) => {
    app.on('browser-window-created', (_event, window) => {
      window.once('closed', () => ((globalThis as MainRecords).lastWindowClosedAt = Date.now()))
    })
  })
  return () => app.evaluate(() => (globalThis as MainRecords).lastWindowClosedAt)
}

async function expectReadyBreak(window: Page): Promise<void> {
  await expect(window.getByRole('heading', { name: 'Short break' })).toBeVisible()
  await expect(window.getByText('Ready', { exact: true })).toBeVisible()
  await expect(window.getByRole('status')).toHaveText('Focus session complete')
}

test.describe('session-end ritual', () => {
  test('a focus session ends in the invitation, the sunset and a running break', async () => {
    const launched = await launch()
    const { app, window, close } = launched
    try {
      const phaseEnd = await recordPhaseEnd(app)
      const lastWindowClosedAt = await recordWindowCloses(app)
      const sunset = await openSunset(launched)
      await closing(sunset, () => sunset.getByRole('button', { name: 'Start break' }).click())

      await expect(window.getByRole('heading', { name: 'Short break' })).toBeVisible()
      await expect(window.getByText('Running', { exact: true })).toBeVisible()
      await expect.poll(() => ritualWindowCount(app)).toBe(0)

      // Both times come from main, so the waits above do not hide a window that stayed too long.
      const breakStartedAt = await window.evaluate(async () => {
        const state = await (globalThis as unknown as PageGlobals).api.timerGetState()
        return state.ok && state.value.endsAt !== null
          ? state.value.endsAt - state.value.durationMs
          : null
      })
      expect(breakStartedAt).not.toBeNull()
      const stayed = ((await lastWindowClosedAt()) ?? NaN) - (breakStartedAt as number)
      expect(
        stayed,
        `the last window closed ${stayed} ms after the break started`
      ).toBeLessThanOrEqual(CLOSE_BUDGET_MS)
      // The invitation stood in for the system signals.
      expect(await phaseEnd()).toEqual({ windowsOpened: 2, dockBounces: 0 })
    } finally {
      await close()
    }
  })

  test("the invitation is visible within 1 s of the session's end", async () => {
    const { app, window, close } = await launch()
    try {
      await startFocus(window)
      const endsAt = await window.evaluate(async () => {
        const state = await (globalThis as unknown as PageGlobals).api.timerGetState()
        return state.ok ? state.value.endsAt : null
      })
      expect(endsAt).not.toBeNull()

      // Watched from inside main, so Playwright's round trips do not count.
      const visibleAt = await app.evaluate(
        ({ BrowserWindow }, giveUpAt) =>
          new Promise<number | null>((resolve) => {
            const watch = setInterval(() => {
              const visible = BrowserWindow.getAllWindows().some(
                (w) => w.webContents.getURL().includes('view=invitation') && w.isVisible()
              )
              if (!visible && Date.now() < giveUpAt) return
              clearInterval(watch)
              resolve(visible ? Date.now() : null)
            }, 5)
          }),
        (endsAt as number) + 5_000
      )
      expect(visibleAt, 'the invitation never became visible').not.toBeNull()
      const delay = (visibleAt as number) - (endsAt as number)
      expect(delay, `visible ${delay} ms after the end`).toBeGreaterThanOrEqual(0)
      expect(delay, `visible ${delay} ms after the end`).toBeLessThanOrEqual(INVITATION_BUDGET_MS)
    } finally {
      await close()
    }
  })

  test('the invitation shows without taking focus', async () => {
    const { app, window, close } = await launch()
    try {
      const invitation = await ritualPage(app, 'invitation', () => startFocus(window))
      const browserWindow = await app.browserWindow(invitation)
      await expect.poll(() => browserWindow.evaluate((w) => w.isVisible())).toBe(true)
      expect(await browserWindow.evaluate((w) => w.isFocused())).toBe(false)
    } finally {
      await close()
    }
  })

  test('Esc in the sunset leaves the break ready', async () => {
    const launched = await launch()
    const { app, window, close } = launched
    try {
      const sunset = await openSunset(launched)
      await expect(sunset.getByRole('button', { name: 'Leave' })).toBeVisible()
      await closing(sunset, () => sunset.keyboard.press('Escape'))

      await expectReadyBreak(window)
      await expect.poll(() => ritualWindowCount(app)).toBe(0)
    } finally {
      await close()
    }
  })

  test('quiet mode opens no window', async () => {
    const { app, window, close } = await launch()
    try {
      const phaseEnd = await recordPhaseEnd(app)
      const quiet = window.getByRole('switch', { name: 'Quiet mode' })
      await quiet.click()
      await expect(quiet).toBeChecked()

      await startFocus(window)
      // Main opens ritual windows before it tells this window about the end, so one would exist now.
      await expectReadyBreak(window)
      expect(await phaseEnd()).toEqual({ windowsOpened: 0, dockBounces: 1 })
      expect(await ritualWindowCount(app)).toBe(0)
    } finally {
      await close()
    }
  })

  test('an invitation that cannot show in time falls back', async () => {
    const { app, window, close } = await launch({ showTimeoutMs: 1 })
    try {
      const phaseEnd = await recordPhaseEnd(app)
      await startFocus(window)
      await expectReadyBreak(window)

      // The invitation was tried, and the system signal it stood in for went out after all.
      await expect.poll(phaseEnd).toEqual({ windowsOpened: 1, dockBounces: 1 })
      const stage = await window.evaluate(async () => {
        const state = await (globalThis as unknown as PageGlobals).api.ritualGetState()
        return state.ok ? state.value.stage : null
      })
      expect(stage).toBe('idle')
      await expect.poll(() => ritualWindowCount(app)).toBe(0)
    } finally {
      await close()
    }
  })

  test('quitting during the sunset is not blocked', async () => {
    const launched = await launch()
    try {
      await openSunset(launched)
    } finally {
      await launched.close()
    }
  })

  test('the quit confirmation is never under the sunset', async () => {
    const launched = await launch()
    const { app, window, close } = launched
    try {
      await openSunset(launched)
      // Answers Cancel, so the app stays up and can be asked what was open at the time.
      await app.evaluate(({ app, BrowserWindow, dialog }) => {
        const records = globalThis as MainRecords
        records.ritualWindowsWhenAsked = []
        dialog.showMessageBox = (async () => {
          const ritual = BrowserWindow.getAllWindows().filter((w) =>
            w.webContents.getURL().includes('view=')
          )
          records.ritualWindowsWhenAsked?.push(ritual.length)
          return { response: 1, checkboxChecked: false }
        }) as never
        app.quit()
      })
      await expect
        .poll(() => app.evaluate(() => (globalThis as MainRecords).ritualWindowsWhenAsked))
        .toEqual([0])
      await expectReadyBreak(window)
    } finally {
      await close()
    }
  })
})
