import {
  createRitualState,
  DEFAULT_RITUAL_CONFIG,
  isRitualCommand,
  nextReminderAt,
  ritualTransition,
  toRitualSnapshot,
  type RitualConfig,
  type RitualEffect,
  type RitualInput,
  type RitualSnapshot,
  type RitualView
} from '@shared/ritual'
import type { Notice, TimerSnapshot } from '@shared/timer'
import type { ReadyPhase, Signals } from './signals'
import type { RitualWindowEvents, RitualWindows } from './ritual-windows'

type PhaseEndSignals = Pick<Signals, 'notify' | 'bounceDock'>

/** The longest delay a timeout can hold. A longer one fires at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1

export interface RitualControllerOptions {
  now(): number
  signals: PhaseEndSignals
  createWindows(events: RitualWindowEvents): RitualWindows
  broadcast(snapshot: RitualSnapshot): void
  assistiveTechActive(): boolean
  config?: RitualConfig
}

export interface RitualController {
  /** Given to the timer service in place of the real signals. */
  timerSignals: PhaseEndSignals
  /** Every timer snapshot main broadcasts. */
  timerChanged(snapshot: TimerSnapshot): void
  getSnapshot(): RitualSnapshot
  /** The payload is untrusted: a malformed one changes nothing. */
  command(payload: unknown): RitualSnapshot
  wake(): void
  /** Ends the ritual without a fade, for a quit. */
  closeNow(): void
}

/** A focus end's notification, kept until the invitation ends: a failure sends it instead. */
interface HeldEnd {
  notice: Notice
  ready: ReadyPhase
}

/**
 * The imperative shell around the ritual rules: holds the one `RitualState`, feeds each input
 * with the current time, carries out the effects, keeps the ritual windows in step with the stage
 * and broadcasts a snapshot when the state changed. A focus session never ends without a signal:
 * the invitation replaces the notification and the bounce, and any failure sends them after all.
 */
export function createRitualController(options: RitualControllerOptions): RitualController {
  const { now, signals, broadcast, assistiveTechActive, config = DEFAULT_RITUAL_CONFIG } = options
  let state = createRitualState()
  /** A focus end the timer service has notified, whose snapshot has not arrived yet. */
  let inHand: HeldEnd | null = null
  /** The focus end the current invitation stands in for. */
  let kept: HeldEnd | null = null
  let showTimeout: ReturnType<typeof setTimeout> | undefined
  let reminderTimeout: ReturnType<typeof setTimeout> | undefined
  // Windows may report back from inside `sync`: inputs queue up and run one at a time, in order.
  const queue: RitualInput[] = []
  let draining = false

  const windows = options.createWindows({
    onInvitationShown: () => shown('invitation'),
    onSunsetShown: () => shown('sunset'),
    onFailed: () => safely('window failure', () => dispatch({ kind: 'failed' })),
    onLeft: () =>
      safely('window left', () => dispatch({ kind: 'command', command: { type: 'close' } }))
  })

  /** A late report of a window that has been replaced must not cancel its successor's timeout. */
  function shown(view: RitualView): void {
    if (state.stage === view) clearShowTimeout()
  }

  function clearShowTimeout(): void {
    clearTimeout(showTimeout)
    showTimeout = undefined
  }

  function dispatch(input: RitualInput): void {
    queue.push(input)
    if (draining) return
    draining = true
    try {
      for (let next = queue.shift(); next; next = queue.shift()) step(next)
    } finally {
      draining = false
      queue.length = 0
    }
  }

  /** Effects first, then the windows, then the broadcast. */
  function step(input: RitualInput): void {
    const before = state
    const result = ritualTransition(state, input, now(), config)
    state = result.state
    for (const effect of result.effects) runEffect(effect)
    if (state.stage !== before.stage) {
      // Armed before `sync`: a window that shows at once must be able to cancel it.
      clearShowTimeout()
      if (state.stage !== 'idle') {
        showTimeout = setTimeout(
          () => safely('show timeout', () => dispatch({ kind: 'failed' })),
          config.showTimeoutMs
        )
      }
    }
    if (state !== before) {
      syncWindows()
      safely('broadcast', () => broadcast(toRitualSnapshot(state, config)))
    }
    if (state.stage !== 'invitation') kept = null
    armReminder()
  }

  function runEffect(effect: RitualEffect): void {
    if (kept) sendSignals(kept, effect.notify, effect.bounce)
  }

  function sendSignals(held: HeldEnd, notify: boolean, bounce: boolean): void {
    if (notify) {
      safely('notify', () => signals.notify(held.notice, held.ready, { silent: state.quiet }))
    }
    if (bounce) safely('bounce', () => signals.bounceDock())
  }

  function syncWindows(): void {
    try {
      windows.sync(state.stage)
    } catch (error) {
      console.error('[ritual] windows failed', error)
      queue.push({ kind: 'failed' })
    }
  }

  /** One timeout at the next reminder, set again after every input, even one that changed nothing. */
  function armReminder(): void {
    clearTimeout(reminderTimeout)
    reminderTimeout = undefined
    const due = nextReminderAt(state, config)
    if (due === null) return
    reminderTimeout = setTimeout(
      () => safely('reminder', () => dispatch({ kind: 'tick' })),
      // After a clock set far back the reminder is further away than that: wait, then look again.
      Math.min(Math.max(0, due - now()), MAX_TIMEOUT_MS)
    )
  }

  function safely(what: string, run: () => void): void {
    try {
      run()
    } catch (error) {
      console.error(`[ritual] ${what} failed`, error)
    }
  }

  function isFocusEnd(notice: Notice): boolean {
    return notice.kind === 'phaseEnded' && notice.endedPhase === 'focus'
  }

  return {
    timerSignals: {
      notify(notice, ready) {
        if (isFocusEnd(notice)) {
          inHand = { notice, ready }
          return
        }
        safely('notify', () => signals.notify(notice, ready, { silent: state.quiet }))
      },

      bounceDock() {
        if (inHand) return
        safely('bounce', () => signals.bounceDock())
      }
    },

    timerChanged(snapshot) {
      const held = inHand
      inHand = null
      try {
        const input: RitualInput = held
          ? {
              kind: 'focusEnded',
              timerRevision: snapshot.revision,
              assistiveTech: assistiveTechActive()
            }
          : { kind: 'timerChanged', timerRevision: snapshot.revision }
        if (held) kept = held
        dispatch(input)
      } catch (error) {
        console.error('[ritual] timerChanged failed', error)
        if (held) sendSignals(held, true, true)
      }
    },

    getSnapshot: () => toRitualSnapshot(state, config),

    command(payload) {
      if (isRitualCommand(payload)) {
        safely('command', () => dispatch({ kind: 'command', command: payload }))
      }
      return toRitualSnapshot(state, config)
    },

    wake: () => safely('wake', () => dispatch({ kind: 'tick' })),

    closeNow() {
      clearShowTimeout()
      clearTimeout(reminderTimeout)
      reminderTimeout = undefined
      queue.length = 0
      inHand = kept = null
      const changed = state.stage !== 'idle'
      state = { ...createRitualState(), quiet: state.quiet }
      safely('closeNow', () => windows.closeNow())
      // A quit can still be cancelled, and the timer window must not keep a dead invitation.
      if (changed) safely('broadcast', () => broadcast(toRitualSnapshot(state, config)))
    }
  }
}
