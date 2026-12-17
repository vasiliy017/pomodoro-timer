import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RitualSnapshot } from '@shared/ritual'
import type { Notice, TimerSnapshot } from '@shared/timer'
import { createRitualController } from './ritual-controller'
import type { ReadyPhase } from './signals'
import type { RitualWindowEvents, RitualWindows } from './ritual-windows'

const MINUTE = 60_000
const focusNotice: Notice = { kind: 'phaseEnded', endedPhase: 'focus', counted: true }
const breakNotice: Notice = { kind: 'phaseEnded', endedPhase: 'shortBreak', counted: false }
const asleepNotice: Notice = { kind: 'endedWhileAsleep', endedPhase: 'focus', counted: false }
const toBreak: ReadyPhase = { phase: 'shortBreak', focusNumber: null }
const toFocus: ReadyPhase = { phase: 'focus', focusNumber: 2 }

function timerSnapshot(revision: number): TimerSnapshot {
  return { revision } as TimerSnapshot
}

function setup({ assistive = false } = {}) {
  let events!: RitualWindowEvents
  const windows = { sync: vi.fn<RitualWindows['sync']>(), closeNow: vi.fn() }
  const signals = { notify: vi.fn(), bounceDock: vi.fn() }
  const broadcast = vi.fn<(snapshot: RitualSnapshot) => void>()
  const controller = createRitualController({
    now: () => Date.now(),
    signals,
    createWindows: (given) => {
      events = given
      return windows
    },
    broadcast,
    assistiveTechActive: () => assistive
  })
  let revision = 0
  /** What the timer service does at the end of a phase: notify, bounce, then broadcast. */
  function endPhase(notice: Notice, ready: ReadyPhase): void {
    controller.timerSignals.notify(notice, ready)
    controller.timerSignals.bounceDock()
    controller.timerChanged(timerSnapshot(++revision))
  }
  return {
    controller,
    windows,
    signals,
    broadcast,
    endPhase,
    events: () => events,
    stages: () => broadcast.mock.calls.map(([snapshot]) => snapshot.stage),
    lastBroadcast: () => broadcast.mock.calls.at(-1)?.[0]
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-16T10:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a focus end', () => {
  it('shows the invitation instead of the notification and the bounce', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    expect(t.windows.sync).toHaveBeenCalledWith('invitation')
    expect(t.signals.notify).not.toHaveBeenCalled()
    expect(t.signals.bounceDock).not.toHaveBeenCalled()
    expect(t.lastBroadcast()?.stage).toBe('invitation')
    expect(t.controller.getSnapshot().stage).toBe('invitation')
  })

  it('a break end and an end during sleep pass straight through', () => {
    const t = setup()
    t.endPhase(breakNotice, toFocus)
    t.endPhase(asleepNotice, toBreak)
    expect(t.signals.notify).toHaveBeenNthCalledWith(1, breakNotice, toFocus, { silent: false })
    expect(t.signals.notify).toHaveBeenNthCalledWith(2, asleepNotice, toBreak, { silent: false })
    expect(t.signals.bounceDock).toHaveBeenCalledTimes(2)
    expect(t.windows.sync).not.toHaveBeenCalledWith('invitation')
  })

  it('quiet mode sends a silent notification and a bounce at a focus end, and silences break ends', () => {
    const t = setup()
    t.controller.command({ type: 'setQuiet', quiet: true })
    t.endPhase(focusNotice, toBreak)
    expect(t.signals.notify).toHaveBeenCalledOnce()
    expect(t.signals.notify).toHaveBeenLastCalledWith(focusNotice, toBreak, { silent: true })
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
    expect(t.windows.sync).not.toHaveBeenCalledWith('invitation')

    t.endPhase(breakNotice, toFocus)
    expect(t.signals.notify).toHaveBeenLastCalledWith(breakNotice, toFocus, { silent: true })
    expect(t.signals.bounceDock).toHaveBeenCalledTimes(2)
  })

  it('assistive technology gets the notification as well, without a bounce', () => {
    const t = setup({ assistive: true })
    t.endPhase(focusNotice, toBreak)
    expect(t.signals.notify).toHaveBeenCalledOnce()
    expect(t.signals.notify).toHaveBeenCalledWith(focusNotice, toBreak, { silent: false })
    expect(t.signals.bounceDock).not.toHaveBeenCalled()
    expect(t.windows.sync).toHaveBeenCalledWith('invitation')
  })
})

describe('when the invitation does not appear', () => {
  it('no window within 3 s falls back to both signals', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    vi.advanceTimersByTime(2_999)
    expect(t.signals.notify).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(t.signals.notify).toHaveBeenCalledOnce()
    expect(t.signals.notify).toHaveBeenCalledWith(focusNotice, toBreak, { silent: false })
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
    expect(t.controller.getSnapshot().stage).toBe('idle')
    expect(t.windows.sync).toHaveBeenLastCalledWith('idle')
  })

  it('onInvitationShown cancels the fallback', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    vi.advanceTimersByTime(10_000)
    expect(t.signals.notify).not.toHaveBeenCalled()
    expect(t.signals.bounceDock).not.toHaveBeenCalled()
    expect(t.controller.getSnapshot().stage).toBe('invitation')
  })

  it('a window that throws on opening falls back at once', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = setup()
    t.windows.sync.mockImplementation((stage) => {
      if (stage === 'invitation') throw new Error('no window')
    })
    expect(() => t.endPhase(focusNotice, toBreak)).not.toThrow()
    expect(t.signals.notify).toHaveBeenCalledOnce()
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith('[ritual] windows failed', expect.any(Error))
    expect(t.controller.getSnapshot().stage).toBe('idle')
  })

  it('a crash of the waiting invitation falls back', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onFailed()
    expect(t.signals.notify).toHaveBeenCalledOnce()
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
    expect(t.controller.getSnapshot().stage).toBe('idle')
    expect(t.windows.sync).toHaveBeenLastCalledWith('idle')
  })

  it('a crash of the shown invitation falls back with the held notice', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.events().onFailed()
    expect(t.signals.notify).toHaveBeenCalledWith(focusNotice, toBreak, { silent: false })
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
  })

  it('a crash of the sunset only closes it', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.controller.command({ type: 'open' })
    expect(t.controller.getSnapshot().stage).toBe('sunset')
    t.events().onFailed()
    expect(t.signals.notify).not.toHaveBeenCalled()
    expect(t.signals.bounceDock).not.toHaveBeenCalled()
    expect(t.controller.getSnapshot().stage).toBe('idle')
    expect(t.windows.sync).toHaveBeenLastCalledWith('idle')
  })

  it('a signal that throws does not stop the window, and a window that throws does not stop the signals', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = setup({ assistive: true })
    t.signals.notify.mockImplementation(() => {
      throw new Error('no notifications')
    })
    t.endPhase(focusNotice, toBreak)
    expect(t.windows.sync).toHaveBeenCalledWith('invitation')
    expect(error).toHaveBeenCalledWith('[ritual] notify failed', expect.any(Error))

    t.windows.sync.mockImplementation(() => {
      throw new Error('no window')
    })
    t.controller.command({ type: 'close' })
    t.endPhase(focusNotice, toBreak)
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
  })
})

describe('events that arrive from inside sync', () => {
  it('an invitation shown at once is not followed by the fallback', () => {
    const t = setup()
    t.windows.sync.mockImplementation((stage) => {
      if (stage === 'invitation') t.events().onInvitationShown()
    })
    t.endPhase(focusNotice, toBreak)
    vi.advanceTimersByTime(10_000)
    expect(t.signals.notify).not.toHaveBeenCalled()
    expect(t.controller.getSnapshot().stage).toBe('invitation')
  })

  it('a failure reported at once falls back once and settles the stage', () => {
    const t = setup()
    t.windows.sync.mockImplementation((stage) => {
      if (stage === 'invitation') t.events().onFailed()
    })
    t.endPhase(focusNotice, toBreak)
    vi.advanceTimersByTime(10_000)
    expect(t.signals.notify).toHaveBeenCalledOnce()
    expect(t.signals.bounceDock).toHaveBeenCalledOnce()
    expect(t.windows.sync).toHaveBeenLastCalledWith('idle')
    expect(t.stages()).toEqual(['invitation', 'idle'])
    expect(t.controller.getSnapshot().stage).toBe('idle')
  })
})

describe('the sunset', () => {
  /** A sunset whose window has been asked for but is not on screen yet. */
  function openSunset() {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.controller.command({ type: 'open' })
    return t
  }

  it('that does not appear within 3 s is given up without a signal', () => {
    const t = openSunset()
    vi.advanceTimersByTime(2_999)
    expect(t.controller.getSnapshot().stage).toBe('sunset')
    vi.advanceTimersByTime(1)
    expect(t.controller.getSnapshot().stage).toBe('idle')
    expect(t.windows.sync).toHaveBeenLastCalledWith('idle')
    expect(t.lastBroadcast()?.stage).toBe('idle')
    expect(t.signals.notify).not.toHaveBeenCalled()
    expect(t.signals.bounceDock).not.toHaveBeenCalled()
  })

  it('that appears in time stays', () => {
    const t = openSunset()
    t.events().onSunsetShown()
    vi.advanceTimersByTime(MINUTE)
    expect(t.controller.getSnapshot().stage).toBe('sunset')
  })

  it('gets its own 3 s when the invitation is answered before it was reported shown', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    vi.advanceTimersByTime(2_000)
    t.controller.command({ type: 'open' })
    t.events().onInvitationShown() // too late: it must not cancel the sunset's timeout
    vi.advanceTimersByTime(2_999)
    expect(t.controller.getSnapshot().stage).toBe('sunset')
    vi.advanceTimersByTime(1)
    expect(t.controller.getSnapshot().stage).toBe('idle')
  })

  it('leaving the sunset closes it', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.controller.command({ type: 'open' })
    t.events().onLeft()
    expect(t.controller.getSnapshot().stage).toBe('idle')
    expect(t.windows.sync).toHaveBeenLastCalledWith('idle')
    expect(t.signals.notify).not.toHaveBeenCalled()
    expect(t.signals.bounceDock).not.toHaveBeenCalled()
  })
})

describe('reminders', () => {
  it('are broadcast at 3 and 8 minutes', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    vi.advanceTimersByTime(3 * MINUTE)
    expect(t.lastBroadcast()?.remindersShown).toBe(1)
    vi.advanceTimersByTime(5 * MINUTE)
    expect(t.lastBroadcast()?.remindersShown).toBe(2)
    expect(t.signals.notify).not.toHaveBeenCalled()
  })

  it('wake re-arms the reminders from the wall clock', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    vi.setSystemTime(Date.now() + 7 * MINUTE)
    t.controller.wake()
    vi.advanceTimersByTime(MINUTE)
    expect(t.lastBroadcast()?.remindersShown).toBe(1)
  })

  it('a timeout that fires before the due time is armed again', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    vi.setSystemTime(Date.now() - MINUTE)
    vi.advanceTimersByTime(3 * MINUTE)
    expect(t.lastBroadcast()?.remindersShown).toBe(0)
    vi.advanceTimersByTime(MINUTE)
    expect(t.lastBroadcast()?.remindersShown).toBe(1)
  })

  it('a clock set back 30 days arms one timeout and does not spin', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    vi.setSystemTime(Date.now() - 30 * 24 * 60 * MINUTE)
    const armed = vi.spyOn(globalThis, 'setTimeout')
    t.controller.wake()
    // A longer delay than a timeout can hold would fire at once, again and again.
    vi.advanceTimersByTime(1_000)
    expect(armed).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(1)
  })
})

describe('commands', () => {
  it('a malformed command changes nothing', () => {
    const t = setup()
    const before = t.controller.getSnapshot()
    expect(t.controller.command({ type: 'start' })).toEqual(before)
    expect(t.broadcast).not.toHaveBeenCalled()
  })

  it('broadcasts only when the state changed', () => {
    const t = setup()
    t.controller.command({ type: 'close' })
    expect(t.broadcast).not.toHaveBeenCalled()
  })
})

describe('closeNow', () => {
  it('closes the windows at once and leaves the controller usable', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.controller.closeNow()
    expect(t.windows.closeNow).toHaveBeenCalledOnce()
    expect(t.controller.getSnapshot().stage).toBe('idle')
    vi.advanceTimersByTime(10 * MINUTE)
    expect(t.signals.notify).not.toHaveBeenCalled()

    t.windows.sync.mockClear()
    t.endPhase(focusNotice, toBreak)
    expect(t.windows.sync).toHaveBeenCalledWith('invitation')
    expect(t.controller.getSnapshot().stage).toBe('invitation')
  })

  it('keeps quiet mode', () => {
    const t = setup()
    t.controller.command({ type: 'setQuiet', quiet: true })
    t.controller.closeNow()
    expect(t.controller.getSnapshot().quiet).toBe(true)
  })

  it('broadcasts the idle snapshot once when it closes an invitation', () => {
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.broadcast.mockClear()
    t.controller.closeNow()
    expect(t.broadcast).toHaveBeenCalledOnce()
    expect(t.lastBroadcast()?.stage).toBe('idle')
  })

  it('broadcasts nothing while idle', () => {
    const t = setup()
    t.controller.closeNow()
    expect(t.broadcast).not.toHaveBeenCalled()
    expect(t.windows.closeNow).toHaveBeenCalledOnce()
  })

  it('a broadcast that throws does not stop it', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const t = setup()
    t.endPhase(focusNotice, toBreak)
    t.events().onInvitationShown()
    t.broadcast.mockImplementation(() => {
      throw new Error('window gone')
    })
    expect(() => t.controller.closeNow()).not.toThrow()
    expect(t.windows.closeNow).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith('[ritual] broadcast failed', expect.any(Error))
  })
})
