/**
 * The session-end ritual rules. Pure like `timer.ts`: time is always an input, never read here.
 * Main holds the state and carries out the effects; the ritual windows only display snapshots.
 */

export type RitualStage = 'idle' | 'invitation' | 'sunset'
/** There are two ritual windows, each with one screen of its own. */
export type RitualView = 'invitation' | 'sunset'

export interface RitualConfig {
  firstReminderMs: number
  secondReminderMs: number
  sunsetMs: number
  /**
   * How long a ritual window gets to appear. After that the system signals stand in for an
   * invitation, and a sunset is given up.
   */
  showTimeoutMs: number
}

export const DEFAULT_RITUAL_CONFIG: RitualConfig = {
  firstReminderMs: 180_000,
  secondReminderMs: 480_000,
  sunsetMs: 30_000,
  showTimeoutMs: 3_000
}

/** A reminder later than this after its due time is dropped (the Mac slept through it). */
export const REMINDER_GRACE_MS = 5_000

/** The ritual as main holds it. In memory only, never persisted. */
export interface RitualState {
  stage: RitualStage
  quiet: boolean
  /** The timer state the ritual belongs to. */
  timerRevision: number | null
  /** Epoch ms the focus session ended, not when the card appeared: reminders count from here. */
  invitedAt: number | null
  /** Reminders shown or dropped. */
  remindersHandled: 0 | 1 | 2
  remindersShown: 0 | 1 | 2
  /** A notification already went out with the invitation. */
  announced: boolean
}

/** What the ritual windows show. */
export interface RitualSnapshot {
  stage: RitualStage
  quiet: boolean
  remindersShown: 0 | 1 | 2
  sunsetMs: number
}

/** The only commands a ritual window can send. */
export type RitualCommand =
  { type: 'open' } | { type: 'close' } | { type: 'setQuiet'; quiet: boolean }

/**
 * What can happen to the ritual. `focusEnded` and `timerChanged` come from the timer, `tick` is
 * the armed reminder timeout, and `failed` is an invitation or sunset window that could not be
 * shown in time or crashed.
 */
export type RitualInput =
  | { kind: 'command'; command: RitualCommand }
  | { kind: 'focusEnded'; timerRevision: number; assistiveTech: boolean }
  | { kind: 'timerChanged'; timerRevision: number }
  | { kind: 'tick' }
  | { kind: 'failed' }

/** The system's own signals, which stand in for the ritual when it cannot show. */
export type RitualEffect = { kind: 'signal'; notify: boolean; bounce: boolean }

export interface RitualResult {
  state: RitualState
  effects: RitualEffect[]
}

export function createRitualState(): RitualState {
  return {
    stage: 'idle',
    quiet: false,
    timerRevision: null,
    invitedAt: null,
    remindersHandled: 0,
    remindersShown: 0,
    announced: false
  }
}

/**
 * The one entry point of the rules. An input that changes nothing returns the same state object.
 * Quiet mode never opens a window: the focus end only sends the system signals.
 */
export function ritualTransition(
  state: RitualState,
  input: RitualInput,
  now: number,
  config: RitualConfig
): RitualResult {
  switch (input.kind) {
    case 'command':
      return applyCommand(state, input.command)
    case 'focusEnded':
      if (state.quiet) return { state, effects: [signal(true, true)] }
      return {
        state: {
          ...state,
          stage: 'invitation',
          timerRevision: input.timerRevision,
          invitedAt: now,
          remindersHandled: 0,
          remindersShown: 0,
          announced: input.assistiveTech
        },
        effects: input.assistiveTech ? [signal(true, false)] : []
      }
    case 'timerChanged':
      if (
        state.stage === 'idle' ||
        (state.timerRevision !== null && input.timerRevision <= state.timerRevision)
      ) {
        return unchanged(state)
      }
      return { state: ended(state), effects: [] }
    case 'tick':
      return { state: remind(state, now, config), effects: [] }
    case 'failed':
      if (state.stage === 'idle') return unchanged(state)
      return {
        state: ended(state),
        // A failed sunset needs no fallback: the invitation was already answered.
        effects: state.stage === 'invitation' ? [signal(!state.announced, true)] : []
      }
  }
}

/** When the next reminder is due, or null when none is left or the invitation is not showing. */
export function nextReminderAt(state: RitualState, config: RitualConfig): number | null {
  if (state.stage !== 'invitation' || state.invitedAt === null) return null
  switch (state.remindersHandled) {
    case 0:
      return state.invitedAt + config.firstReminderMs
    case 1:
      return state.invitedAt + config.secondReminderMs
    case 2:
      return null
  }
}

export function toRitualSnapshot(state: RitualState, config: RitualConfig): RitualSnapshot {
  return {
    stage: state.stage,
    quiet: state.quiet,
    remindersShown: state.remindersShown,
    sunsetMs: config.sunsetMs
  }
}

/** Main runs this on every ritual command payload: the renderer is untrusted. */
export function isRitualCommand(value: unknown): value is RitualCommand {
  if (typeof value !== 'object' || value === null) return false
  const { type, quiet } = value as Record<string, unknown>
  const keys = Object.keys(value).length
  if (type === 'open' || type === 'close') return keys === 1
  return type === 'setQuiet' && keys === 2 && typeof quiet === 'boolean'
}

/** Reads `?view=` from the ritual window's URL search string. */
export function parseRitualView(search: string): RitualView | null {
  const view = new URLSearchParams(search).get('view')
  return view === 'invitation' || view === 'sunset' ? view : null
}

function applyCommand(state: RitualState, command: RitualCommand): RitualResult {
  switch (command.type) {
    case 'open':
      if (state.stage !== 'invitation') return unchanged(state)
      return { state: { ...state, stage: 'sunset' }, effects: [] }
    case 'close':
      return state.stage === 'idle' ? unchanged(state) : { state: ended(state), effects: [] }
    case 'setQuiet':
      if (command.quiet === state.quiet) return unchanged(state)
      return { state: { ...ended(state), quiet: command.quiet }, effects: [] }
  }
}

/** Handles every reminder now due: shows one within the grace period, drops the rest. */
function remind(state: RitualState, now: number, config: RitualConfig): RitualState {
  let next = state
  for (let due = nextReminderAt(next, config); due !== null && now >= due;) {
    const shown = now - due <= REMINDER_GRACE_MS
    next = {
      ...next,
      remindersHandled: (next.remindersHandled + 1) as 1 | 2,
      remindersShown: (next.remindersShown + (shown ? 1 : 0)) as 0 | 1 | 2
    }
    due = nextReminderAt(next, config)
  }
  return next
}

/** Back to idle; only quiet mode outlives the ritual. */
function ended(state: RitualState): RitualState {
  return { ...createRitualState(), quiet: state.quiet }
}

function signal(notify: boolean, bounce: boolean): RitualEffect {
  return { kind: 'signal', notify, bounce }
}

function unchanged(state: RitualState): RitualResult {
  return { state, effects: [] }
}
