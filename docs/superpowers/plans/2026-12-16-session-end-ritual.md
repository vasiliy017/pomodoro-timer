# Session-end Ritual Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a focus session ends, a quiet invitation appears over the user's work and, on a click, opens a 30-second sunset that leads to the break.

**Architecture:** Pure ritual rules in `src/shared/ritual.ts` hold the stage, reminders and quiet mode. A controller in main sits between the timer service and the signals: it catches the end of a focus session and drives two windows (a small `panel` for the invitation, a transparent window over one display for the sunset). Both windows load the existing renderer page with a `?view=` query.

**Tech Stack:** Electron 45.2.1, React 19, TypeScript, CSS Modules, Motion (`useReducedMotion` only), Vitest, Playwright `_electron`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-16-session-end-ritual-design.md`

## Global Constraints

- **Commits need the owner's explicit "ok, go".** Where a step says "Commit", propose the message and commit only once that go covers it. Never push.
- Reminders at 3 and 8 minutes, silent, then none. Sunset about 30 s. Invitation fade-in about 2 s. Fallback after 3 s.
- The invitation never takes the keyboard. No invisible window may block the mouse. A focus session never ends with no signal.
- `TimerSnapshot` and the rules in `src/shared/timer.ts` do not change.
- `src/shared` stays pure. Channel strings exist only in `src/shared/ipc.ts`, handlers only in `src/main/ipc.ts`. Every window has `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Design values live in `tokens.css`. CSS Modules only. Reduced motion gets a still equivalent, not a missing one.
- Nothing is written to disk. Quiet mode is off at every launch.
- UI text is in English; exact copy is given in the tasks.
- Done means `npm run typecheck`, `npm run lint` and `npm test` pass after every task, and `npm run test:e2e` after Task 9.
- Unset `ELECTRON_RUN_AS_NODE` before starting the app by hand from VS Code.

## Review Focus

1. **The sunset page crashes.** A dead transparent layer must not stay over the screen: the window goes at once. (Task 3, Task 4)
2. **A display to the left of or above the main one** has negative coordinates: the invitation still lands on the display with the pointer. (Task 3)
3. **The clock jumps while the invitation waits.** A timeout that fires early changes nothing and is armed again; a long-overdue reminder is dropped. (Task 2, Task 4)
4. **A new invitation opens while the old one is still fading.** The old fade must not close the new window. (Task 3)
5. **A double click on the card, or a held Enter in the sunset,** has the effect of one press. (Task 2, Task 7)

## File Structure

| File | Responsibility |
|---|---|
| `src/shared/ritual.ts` (new) | Ritual stages, rules, snapshot, command check, view names |
| `src/main/renderer-page.ts` (new) | The hardened `webPreferences` and loading the page with an optional view |
| `src/main/ritual-windows.ts` (new) | The two windows: bounds, showing, fading out, failure events |
| `src/main/ritual-controller.ts` (new) | Holds the ritual state; connects rules, windows, signals and time |
| `src/main/ritual-config.ts` (new) | Test seam for ritual timings |
| `src/main/signals.ts`, `window.ts`, `ipc.ts`, `index.ts` | Silent notifications; shared page loading; handlers; wiring |
| `src/shared/ipc.ts`, `src/preload/index.ts` | The ritual's calls and event |
| `src/renderer/src/Root.tsx` (new) | Picks the timer app, the invitation or the sunset |
| `src/renderer/src/hooks/useRitualState.ts` (new) | The renderer's view of the ritual |
| `src/renderer/src/screens/InvitationScreen.tsx`, `SunsetScreen.tsx` (new, with CSS) | The two ritual screens |
| `src/renderer/src/components/ui/Switch.tsx`, `components/RitualControls.tsx` (new, with CSS) | Quiet mode and the keyboard way into the sunset |

---

### Task 1: Prove the windows on the owner's Mac

A gate, not product code. The owner has to run it: an agent cannot feel whether typing is disturbed.

**Files:** a throwaway script in a temporary directory outside the repo. Nothing in the repo changes.

**Produces:** the confirmed window options that Task 3 uses and the ADR in Task 11 records.

- [ ] **Step 1: Write the script.** A plain `main.cjs` with two bare windows and inline HTML:
  - Invitation, 5 s after launch: `type: 'panel'`, `frame: false`, `transparent: true`, `resizable: false`, `movable: false`, `fullscreenable: false`, `skipTaskbar: true`, `acceptFirstMouse: true`, `show: false`, then `showInactive()`. 320×84, bottom centre.
  - Sunset, on a click on the invitation: the same options without `acceptFirstMouse`, the bounds of the whole display, a 55% dark background, then `show()`. Esc or `blur` closes it.
  - An ordinary third window, hidden at launch, stands in for the timer window.
  - Log `focus` and `blur` of each window and `app.on('activate')`.

- [ ] **Step 2: The owner runs it** with `env -u ELECTRON_RUN_AS_NODE npx electron <dir>` and fills in this table, first with TextEdit in a normal window, then in full screen:

| Check | Must be |
|---|---|
| Type without stopping while the invitation appears | No letter lost, the caret stays |
| One click on the invitation | The sunset opens on the first click |
| Sunset over a full-screen app | Covers it, no Space switch |
| Esc in the sunset | Closes it, and the next letter typed goes to TextEdit |
| Cmd-Tab during the sunset | `blur` is logged and the sunset closes |
| The hidden third window | Never appears |

- [ ] **Step 3: If a check fails, try these one at a time, in order:** `focusable: false` on the invitation; `setAlwaysOnTop(true, 'screen-saver')`; `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })`. Note which were needed.

- [ ] **Step 4: Decide.** All rows pass: go on with the options noted. Typing is still disturbed: **stop** and go back to the owner with the approaches in the spec.

---

### Task 2: Ritual rules

**Files:**
- Create: `src/shared/ritual.ts`
- Test: `src/shared/ritual.test.ts`

**Interfaces — Produces:**

```ts
export type RitualStage = 'idle' | 'invitation' | 'sunset'
export type RitualView = 'invitation' | 'sunset'
export interface RitualConfig {
  firstReminderMs: number; secondReminderMs: number; sunsetMs: number; showTimeoutMs: number
}
export const DEFAULT_RITUAL_CONFIG: RitualConfig // 180_000, 480_000, 30_000, 3_000
/** A reminder later than this after its due time is dropped (the Mac slept through it). */
export const REMINDER_GRACE_MS = 5_000

export interface RitualState {
  stage: RitualStage
  quiet: boolean
  timerRevision: number | null   // the timer state the ritual belongs to
  invitedAt: number | null       // epoch ms
  remindersHandled: 0 | 1 | 2    // shown or dropped
  remindersShown: 0 | 1 | 2
  announced: boolean             // a notification already went out with the invitation
}
export interface RitualSnapshot {
  stage: RitualStage; quiet: boolean; remindersShown: 0 | 1 | 2; sunsetMs: number
}
export type RitualCommand = { type: 'open' } | { type: 'close' } | { type: 'setQuiet'; quiet: boolean }
export type RitualInput =
  | { kind: 'command'; command: RitualCommand }
  | { kind: 'focusEnded'; timerRevision: number; assistiveTech: boolean }
  | { kind: 'timerChanged'; timerRevision: number }
  | { kind: 'tick' }
  | { kind: 'failed' }
export type RitualEffect = { kind: 'signal'; notify: boolean; bounce: boolean }

export function createRitualState(): RitualState
export function ritualTransition(
  state: RitualState, input: RitualInput, now: number, config: RitualConfig
): { state: RitualState; effects: RitualEffect[] }
export function nextReminderAt(state: RitualState, config: RitualConfig): number | null
export function toRitualSnapshot(state: RitualState, config: RitualConfig): RitualSnapshot
export function isRitualCommand(value: unknown): value is RitualCommand
export function parseRitualView(search: string): RitualView | null
```

Like `transition` in `timer.ts`, an input that changes nothing returns the **same** state object.

- [ ] **Step 1: Write the failing tests**

```ts
const C = DEFAULT_RITUAL_CONFIG
const MIN = 60_000
const step = (s: RitualState, input: RitualInput, now = 0) => ritualTransition(s, input, now, C)
const cmd = (command: RitualCommand): RitualInput => ({ kind: 'command', command })
const ended: RitualInput = { kind: 'focusEnded', timerRevision: 2, assistiveTech: false }
const invited = () => step(createRitualState(), ended).state
const sunset = () => step(invited(), cmd({ type: 'open' })).state
const quiet = () => step(createRitualState(), cmd({ type: 'setQuiet', quiet: true })).state

it('a focus end opens the invitation with no system signal', () => {
  const r = step(createRitualState(), ended)
  expect(r.state).toMatchObject({ stage: 'invitation', timerRevision: 2, invitedAt: 0 })
  expect(r.effects).toEqual([])
})
it('with assistive technology it also sends the notification', () => {
  expect(step(createRitualState(), { ...ended, assistiveTech: true }).effects)
    .toEqual([{ kind: 'signal', notify: true, bounce: false }])
})
it('in quiet mode it sends the system signals and opens nothing', () => {
  const r = step(quiet(), ended)
  expect(r.state.stage).toBe('idle')
  expect(r.effects).toEqual([{ kind: 'signal', notify: true, bounce: true }])
})
it('open goes to the sunset; a second open changes nothing', () => {
  const s = sunset()
  expect(s.stage).toBe('sunset')
  expect(step(s, cmd({ type: 'open' })).state).toBe(s)
})
it('open does nothing without an invitation', () => {
  const s = createRitualState()
  expect(step(s, cmd({ type: 'open' })).state).toBe(s)
})
it.each([['invitation', invited], ['sunset', sunset]])('close, quiet mode and a newer timer state end the %s', (_, make) => {
  for (const input of [cmd({ type: 'close' }), cmd({ type: 'setQuiet', quiet: true }),
    { kind: 'timerChanged', timerRevision: 3 } as const]) {
    const r = step(make(), input)
    expect(r.state.stage).toBe('idle')
    expect(r.effects).toEqual([])
  }
})
it('the timer revision it belongs to does not close it', () => {
  const s = invited()
  expect(step(s, { kind: 'timerChanged', timerRevision: 2 }).state).toBe(s)
})
it('reminds at 3 and 8 minutes, then never again', () => {
  let s = invited()
  expect(nextReminderAt(s, C)).toBe(3 * MIN)
  s = step(s, { kind: 'tick' }, 3 * MIN).state
  expect(s.remindersShown).toBe(1)
  expect(nextReminderAt(s, C)).toBe(8 * MIN)
  s = step(s, { kind: 'tick' }, 8 * MIN).state
  expect(s.remindersShown).toBe(2)
  expect(nextReminderAt(s, C)).toBeNull()
})
it('a tick before the due time changes nothing (the clock moved back)', () => {
  const s = invited()
  expect(step(s, { kind: 'tick' }, 3 * MIN - 1).state).toBe(s)
})
it('drops reminders slept through, keeps the one still ahead', () => {
  const s = step(invited(), { kind: 'tick' }, 5 * MIN).state
  expect(s).toMatchObject({ remindersShown: 0, remindersHandled: 1, stage: 'invitation' })
  expect(nextReminderAt(s, C)).toBe(8 * MIN)
  expect(step(invited(), { kind: 'tick' }, 60 * MIN).state)
    .toMatchObject({ remindersShown: 0, remindersHandled: 2 })
})
it('the sunset has no reminders', () => expect(nextReminderAt(sunset(), C)).toBeNull())
it('a failed invitation falls back to both signals, a failed sunset to none', () => {
  expect(step(invited(), { kind: 'failed' })).toMatchObject({
    state: { stage: 'idle' }, effects: [{ kind: 'signal', notify: true, bounce: true }]
  })
  expect(step(sunset(), { kind: 'failed' })).toMatchObject({ state: { stage: 'idle' }, effects: [] })
})
it('a failed invitation that was already announced only bounces the Dock', () => {
  const s = step(createRitualState(), { ...ended, assistiveTech: true }).state
  expect(step(s, { kind: 'failed' }).effects).toEqual([{ kind: 'signal', notify: false, bounce: true }])
})
it.each([null, 'open', {}, { type: 'start' }, { type: 'open', extra: 1 }, { type: 'setQuiet' }, { type: 'setQuiet', quiet: 1 }])(
  'rejects the payload %j', (v) => expect(isRitualCommand(v)).toBe(false))
it.each([{ type: 'open' }, { type: 'close' }, { type: 'setQuiet', quiet: false }])(
  'accepts the payload %j', (v) => expect(isRitualCommand(v)).toBe(true))
it('reads the view from the query', () => {
  expect(parseRitualView('?view=sunset')).toBe('sunset')
  expect(parseRitualView('?view=other')).toBeNull()
  expect(parseRitualView('')).toBeNull()
})
```

- [ ] **Step 2: Run** `npx vitest run src/shared/ritual.test.ts`. Expected: FAIL, `./ritual` not found.
- [ ] **Step 3: Implement `src/shared/ritual.ts`** with the interface above. Parse the view with `URLSearchParams`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `npm run typecheck && npm run lint`.
- [ ] **Step 5: Commit** — `feat: add session-end ritual rules`

---

### Task 3: The two windows

**Files:**
- Create: `src/main/renderer-page.ts`, `src/main/ritual-windows.ts`
- Modify: `src/main/window.ts` (use `renderer-page.ts`; behaviour unchanged)
- Test: `src/main/ritual-windows.test.ts`; `src/main/window.test.ts` must pass unedited

**Interfaces:**
- Consumes: `RitualStage`, `RitualView` (Task 2); window options confirmed in Task 1.
- Produces:

```ts
// renderer-page.ts
export const rendererWebPreferences: Electron.WebPreferences
export function loadRendererPage(window: BrowserWindow, view?: RitualView): void

// ritual-windows.ts
export interface RitualWindowEvents {
  onInvitationShown(): void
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
export function createRitualWindows(events: RitualWindowEvents): RitualWindows
export function invitationBounds(workArea: Rectangle): Rectangle
/** How long a closing window stays for its page to fade out. Longer than --motion-duration-slow. */
export const FADE_OUT_MS = 800
```

- [ ] **Step 1: Write the failing tests** in the style of `window.test.ts`: a hoisted `FakeWindow` that records options and calls, has `webContents.on`, `destroy`, `isDestroyed`, `getBounds`, `setBounds`, `setIgnoreMouseEvents`, `showInactive` and `show`, and can `emit`; a fake `screen`; fake timers.

```ts
it('places the card bottom centre of the display, also at negative coordinates', () => {
  expect(invitationBounds({ x: 0, y: 25, width: 1440, height: 875 }))
    .toEqual({ x: 560, y: 788, width: 320, height: 84 })
  expect(invitationBounds({ x: -1920, y: -200, width: 1920, height: 1080 }))
    .toEqual({ x: -1120, y: 768, width: 320, height: 84 })
})
```

| Test name | Assertions |
|---|---|
| `the invitation is a hardened panel on the display with the pointer, shown without focus` | `type: 'panel'`, `acceptFirstMouse: true`, `transparent: true`, `frame: false`, `show: false`, the three `webPreferences`; bounds come from `getDisplayNearestPoint(getCursorScreenPoint())`; after `ready-to-show`: `showInactive` once, `show` and `focus` never, `onInvitationShown` once |
| `each window loads its own view` | packaged: `loadFile(path, { query: { view: 'invitation' } })`, then `'sunset'` |
| `the sunset covers the display that holds the invitation and takes the keyboard` | bounds equal `getDisplayMatching(...).bounds`; `show` called after `ready-to-show` |
| `a closing window stops catching the mouse at once and is destroyed after the fade` | on `sync('idle')`: `setIgnoreMouseEvents(true)` immediately, `destroy` only after `FADE_OUT_MS` |
| `the old fade does not close a new invitation` | `sync('invitation')`, `sync('idle')`, `sync('invitation')`, advance `FADE_OUT_MS`: the first window is destroyed, the second is not |
| `blur on the open sunset reports onLeft; blur while it fades does not` | one call, then none |
| `a crash or a failed load of the current window reports onFailed and destroys it at once` | for `render-process-gone` and `did-fail-load`, for both stages |
| `when its display goes away the invitation moves and the sunset reports onLeft` | `display-removed` with that display's id: `setBounds` on the primary display; `onLeft` once. Another id: nothing |
| `closeNow destroys open and fading windows immediately` | no timer left (`vi.getTimerCount()` is 0) |

- [ ] **Step 2: Run** `npx vitest run src/main/ritual-windows.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `renderer-page.ts`** by moving the `webPreferences` object and the dev-server/`loadFile` branch out of `window.ts`. With a view, use `loadURL(devServerUrl + '?view=' + view)` or `loadFile(path, { query: { view } })`; without one, the calls stay exactly as today.
- [ ] **Step 4: Implement `ritual-windows.ts`.** The invitation is 320×84, 28 px above the bottom of the `workArea`. The window is exactly the size of the card: a transparent margin would catch clicks. Task 1's extra options go in here.
- [ ] **Step 5: Run** `npx vitest run src/main`, then `npm run typecheck && npm run lint`. Expected: PASS, with `window.test.ts` unedited.
- [ ] **Step 6: Commit** — `feat: add invitation and sunset windows`

---

### Task 4: The controller and silent notifications

**Files:**
- Create: `src/main/ritual-controller.ts`
- Modify: `src/main/signals.ts` (`notify` only)
- Test: `src/main/ritual-controller.test.ts`, `src/main/signals.test.ts` (add one test)

**Interfaces:**
- Consumes: Task 2 rules; `RitualWindows`, `RitualWindowEvents` (Task 3); `Signals`, `ReadyPhase`.
- Produces:

```ts
// signals.ts
notify(notice: Notice, ready: ReadyPhase, options?: { silent?: boolean }): void

// ritual-controller.ts
type PhaseEndSignals = Pick<Signals, 'notify' | 'bounceDock'>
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
export function createRitualController(options: RitualControllerOptions): RitualController
```

How an end of a focus session travels, since the timer service calls `notify`, `bounceDock`, then `broadcast` in one go:
1. `timerSignals.notify` with `kind: 'phaseEnded'` and `endedPhase: 'focus'` is held, not sent. Anything else passes through at once with `{ silent: quiet }`.
2. `timerSignals.bounceDock` is swallowed while one is held, and passed through otherwise.
3. `timerChanged(snapshot)` with one held becomes `focusEnded` with `snapshot.revision`; without one it becomes `timerChanged`.

- [ ] **Step 1: Write the failing tests** with fake windows (`sync`, `closeNow` as `vi.fn()`, captured `events`), fake signals and fake timers.

| Test name | Assertions |
|---|---|
| `a focus end shows the invitation instead of the notification and the bounce` | `sync('invitation')`; no signal sent; broadcast has `stage: 'invitation'` |
| `a break end and an end during sleep pass straight through` | `notify(notice, ready, { silent: false })` and one bounce; `sync` never gets `'invitation'` |
| `quiet mode sends a silent notification and a bounce at a focus end, and silences break ends` | `{ silent: true }` in both cases |
| `assistive technology gets the notification as well, without a bounce` | one `notify`, no bounce, `sync('invitation')` |
| `no window within 3 s falls back to both signals` | nothing at 2 999 ms; at 3 000 ms one `notify` with the held notice and phase, one bounce, stage `idle` |
| `onInvitationShown cancels the fallback` | advance 10 s: no signal |
| `a window that throws on opening falls back at once` | `sync` throws: both signals sent, error logged, stage `idle`, `timerChanged` does not throw |
| `a crash of the waiting invitation falls back; a crash of the sunset only closes it` | `events.onFailed()` in each stage |
| `leaving the sunset closes it` | `events.onLeft()`: stage `idle`, no signal |
| `reminders are broadcast at 3 and 8 minutes` | `remindersShown` 1, then 2, after `onInvitationShown` |
| `wake re-arms the reminders from the wall clock` | open at 0; move the clock to 7 min with `vi.setSystemTime` (no timers run); `wake()`; advance 1 min: `remindersShown` is 1 (the 3-minute one dropped) |
| `a timeout that fires before the due time is armed again` | set the clock back 1 min, advance 3 min: 0 shown; advance 1 min more: 1 shown |
| `a malformed command changes nothing` | `command({ type: 'start' })` returns the same snapshot, no broadcast |
| `broadcasts only when the state changed` | `command({ type: 'close' })` while idle: no broadcast |
| `closeNow closes the windows at once and leaves the controller usable` | `windows.closeNow` called, stage `idle`; the next focus end invites again |

In `signals.test.ts`: `notify passes silent to the notification` expects `options.silent` to be `true`; without the option it stays `undefined`, as today.

- [ ] **Step 2: Run** `npx vitest run src/main/ritual-controller.test.ts src/main/signals.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** After every state change, in this order: run effects, `windows.sync(stage)`, broadcast. Arm one timeout from `nextReminderAt` after every input, also one that changed nothing: a tick that came early must be armed again. Keep the show timeout separate. Never let an error out of `timerSignals` or `timerChanged`: log it as `[ritual] …` and, if a focus end is in hand, send both signals.
- [ ] **Step 4: Run** the same command, then `npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add ritual controller with quiet mode and fallback`

---

### Task 5: The bridge

The ritual becomes reachable from the windows. The timer is not connected to it yet, so users see no change.

**Files:**
- Modify: `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `src/renderer/src/main.tsx`, `src/renderer/src/styles/global.css`
- Create: `src/renderer/src/hooks/useRitualState.ts`, `src/renderer/src/Root.tsx`, and placeholder `screens/InvitationScreen.tsx` and `screens/SunsetScreen.tsx` that return `null`
- Test: `src/main/ipc.test.ts`, `src/renderer/src/hooks/useRitualState.test.tsx`, `src/renderer/src/Root.test.tsx`

**Interfaces:**
- Consumes: `RitualController`, `createRitualWindows`, `RitualSnapshot`, `RitualCommand`, `parseRitualView`.
- Produces:

```ts
// InvokeContract                                                      channel
ritualGetState: { args: []; result: RitualSnapshot }                // 'ritual:get-state'
ritualCommand: { args: [command: RitualCommand]; result: RitualSnapshot } // 'ritual:command'
// EventContract
ritualState: RitualSnapshot                                         // 'ritual:state'

// ipc.ts: IpcDependencies gains
ritual: Pick<RitualController, 'getSnapshot' | 'command'>

// useRitualState.ts
export function useRitualState(): {
  ritual: RitualSnapshot | null
  send(command: RitualCommand): Promise<void>
}
// Root.tsx
export function Root(props: { view: RitualView | null }): JSX.Element
```

- [ ] **Step 1: Write the failing tests**
  - `ipc.test.ts`: pass a fake `ritual`; `ritualGetState` returns its snapshot in `ok`; `ritualCommand` passes the raw payload on. Update the contract test to `eventChannels` equal to `{ timerState: 'timer:state', ritualState: 'ritual:state' }`.
  - `useRitualState.test.tsx`, in the style of `useTimerState.test.tsx`: `starts null, then shows the pulled state`; `an event beats a pull that answers later` (the late pull is ignored); `unsubscribes on unmount`; `send passes the command to the bridge`.
  - `Root.test.tsx`, with the three screens mocked: `null` renders the app, `'invitation'` and `'sunset'` render their screens.
- [ ] **Step 2: Run** `npx vitest run src/main/ipc.test.ts src/renderer`. Expected: FAIL.
- [ ] **Step 3: Implement** the contract, preload, handlers, hook and `Root`. In `main.tsx`, `parseRitualView(location.search)` picks the view and, when there is one, sets `document.documentElement.dataset.view`. In `global.css`, `:root[data-view] body` has a transparent background.
- [ ] **Step 4: Create the controller in `index.ts`**, pass it to `registerIpcHandlers`, with `broadcast: (s) => broadcast('ritualState', s)`, `assistiveTechActive: () => app.accessibilitySupportEnabled` and `now: () => systemClock.now()`. Leave the timer's `signals` and `broadcast` alone.
- [ ] **Step 5: Run** `npm test && npm run typecheck && npm run lint && npm run test:e2e`. Expected: PASS.
- [ ] **Step 6: Commit** — `feat: expose the ritual over the IPC bridge`

---

### Task 6: The invitation

**Files:**
- Modify: `src/renderer/src/screens/InvitationScreen.tsx`, `src/renderer/src/styles/tokens.css`
- Create: `InvitationScreen.module.css`, `InvitationScreen.test.tsx` beside it

**Interfaces:** Consumes `useRitualState` (Task 5). Produces nothing for later tasks.

Copy: title `Focus session complete`; second line `Finish your thought, then come breathe`; after a reminder with reduced motion `Still here, whenever you’re ready`; the × button is labelled `Dismiss`.

- [ ] **Step 1: Write the failing tests** (mock `../hooks/useRitualState`; mock `useReducedMotion` from `motion/react`)

| Test name | Assertions |
|---|---|
| `a click on the card opens the sunset` | `send({ type: 'open' })` |
| `× dismisses without opening` | only `send({ type: 'close' })` |
| `the card and × are two separate buttons` | no button inside a button |
| `a reminder makes the ember inhale and leaves the text alone` | for `remindersShown` 1: the ember has class `inhale`; changing to 2 gives a new ember element, so the animation replays |
| `with reduced motion a reminder changes the text instead` | no `inhale`; the second line reads `Still here, whenever you’re ready` |
| `fades out once the stage has moved on` | class `leaving` for `sunset` and `idle` |
| `renders nothing before the first state` | empty |

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/screens/InvitationScreen.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** The card fills its window (320×84) with a border and no shadow, because the window has no room for one. Use `--color-surface`, `--color-text` and `--color-text-muted`; the ember is a radial gradient from `--color-accent-soft` to `--color-accent`. New tokens: `--motion-duration-ritual-in: 2000ms` and `--motion-duration-inhale: 3200ms`, both `0ms` in the reduced-motion block. `leaving` fades over `--motion-duration-slow`. CSS transitions and keyframes only. Both lines of text must fit without clipping.
- [ ] **Step 4: Run** the same command, then `npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add the session-end invitation`

---

### Task 7: The sunset

**Files:**
- Modify: `src/renderer/src/screens/SunsetScreen.tsx`, `src/renderer/src/styles/tokens.css`
- Create: `SunsetScreen.module.css`, `SunsetScreen.test.tsx` beside it

**Interfaces:** Consumes `useRitualState` and the existing `useTimerState` (`snapshot`, `send('start')`).

Copy: early line `That’s enough for now`; ending `Short break, 5 minutes` / `Long break, 15 minutes`, from `durationMs` rounded to minutes, `1 minute` in the singular; buttons `Start break`, or `Close` when the ready phase is a focus session, with `Focus session complete` as the text; the × is labelled `Leave`.

- [ ] **Step 1: Write the failing tests** (mock both hooks and `useReducedMotion`; fake timers; `sunsetMs: 30_000`)

| Test name | Assertions |
|---|---|
| `shows the early line and no break button while the sun sets` | at 2 s the line is there; at 29 999 ms no `Start break` |
| `offers the break when the sun has set, with focus on Start break` | at 30 000 ms: text and focused button |
| `names the long break with its length`; `says 1 minute in the singular` | `Long break, 15 minutes`; `Short break, 1 minute` |
| `Start break sends the ordinary start command` | timer `send('start')` once; a click with `detail: 2` sends nothing; a repeated Enter keydown is prevented |
| `with no break to offer it ends with Close` | ready phase `focus`: `Close` sends `{ type: 'close' }`, no `Start break` |
| `Esc and × leave at any time` | `{ type: 'close' }` before and after the end |
| `a click on the dimmed area does nothing` | no `send` |
| `with reduced motion it shows a still dusk for the same time` | the scene has `data-still`; the ending still comes at 30 000 ms |
| `fades out once the stage is idle` | class `leaving` |

- [ ] **Step 2: Run** `npx vitest run src/renderer/src/screens/SunsetScreen.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** A full-window dimmed layer with the scene centred, `min(600px, 88vw)` by `min(400px, 84vh)`: sky, a night layer that fades in, a sun that moves down behind a hill. The scene's duration comes from the snapshot as an inline `--sunset-duration`, and the CSS animations read it. Use the kit's `Button` (it already ignores held keys). Placeholder scene tokens, replaced by roadmap step 3:

```css
--color-ritual-veil: rgb(29 26 24 / 55%);
--color-dusk-sky-top: #e9a07f;      --color-dusk-sky-low: #f6d3b3;
--color-dusk-night-top: #262338;    --color-dusk-night-low: #6b4658;
--color-dusk-sun: #fff0d9;          --color-dusk-hill: #4a3238;
--color-dusk-text: #fff6ec;
```

- [ ] **Step 4: Run** the same command, then `npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat: add the sunset scene`

---

### Task 8: Quiet mode and the keyboard way in

**Files:**
- Create: `src/renderer/src/components/ui/Switch.tsx` and `src/renderer/src/components/RitualControls.tsx`, each with a `.module.css` and a `.test.tsx`
- Modify: `src/renderer/src/App.tsx` (`<RitualControls />` under `<TimerScreen />`). `TimerScreen` is not touched.

**Interfaces — Produces:**

```ts
export function Switch(props: {
  checked: boolean; label: string; description?: string; onChange(checked: boolean): void
}): JSX.Element
export function RitualControls(): JSX.Element | null
```

Copy: switch `Quiet mode`, description `Focus sessions end with a silent notification`; button `Take a breath`.

- [ ] **Step 1: Write the failing tests**
  - `Switch`: role `switch` with its label; `aria-checked` follows `checked`; a click calls `onChange` with the opposite value; the description is linked with `aria-describedby`.
  - `RitualControls`: nothing before the first state; the switch sends `{ type: 'setQuiet', quiet: true }` and then `false`; `Take a breath` is there only in stage `invitation` and sends `{ type: 'open' }`; no element has role `status` (the timer screen's notice is the only one).
- [ ] **Step 2: Run** `npx vitest run src/renderer/src/components`. Expected: FAIL.
- [ ] **Step 3: Implement**, with the same focus ring as `Button`.
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run lint && npm run test:e2e`. Expected: PASS. The double-click e2e test depends on where the buttons sit: if the new row moves them, change its press points and not the layout.
- [ ] **Step 5: Look at it** with `npm run dev`: at 420×560 nothing is clipped or scrolls, in light and dark, with a paused focus session (the most buttons).
- [ ] **Step 6: Commit** — `feat: add quiet mode switch to the timer window`

---

### Task 9: Connect the timer, end to end

**Files:**
- Create: `src/main/ritual-config.ts`, `src/main/ritual-config.test.ts`, `e2e/ritual.spec.ts`
- Modify: `src/main/index.ts`, `e2e/timer.spec.ts`

**Interfaces — Produces:** `resolveRitualConfig(isPackaged: boolean, raw: string | undefined): RitualConfig`, read from `POMODORO_TEST_RITUAL_CONFIG`, with the same rules as `resolveTimerConfig`: the packaged app ignores it; bad JSON, or a value that is not a positive number, logs and gives the defaults.

- [ ] **Step 1: Write the failing unit tests** for `resolveRitualConfig`, following `timer-config.test.ts`.
- [ ] **Step 2: Write the failing e2e tests.** `launch` as in `timer.spec.ts`, with `{ focusMs: 1_000 }` and ritual `{ sunsetMs: 1_000 }`. Find ritual windows with `app.waitForEvent('window')` and a URL that contains `view=`.

| Test name | Assertions |
|---|---|
| `a focus session ends in the invitation, the sunset and a running break` | Start; the invitation page shows `Focus session complete`; clicking the card opens a `view=sunset` page; `Start break` appears; after the click the timer window shows `Running` under `Short break`; every `view=` window is gone within 2 s |
| `the invitation is visible within 1 s of the session's end` | `isVisible()` true at most 1 000 ms after `endsAt` |
| `the invitation shows without taking focus` | `isVisible()` true and `isFocused()` false for its BrowserWindow |
| `Esc in the sunset leaves the break ready` | the timer window shows `Short break`, `Ready` and the notice |
| `quiet mode opens no window` | switch on; after the session ends no `view=` window exists and the notice shows |
| `an invitation that cannot show in time falls back` | ritual `{ showTimeoutMs: 1 }`: `ritualGetState` gives `idle`, no `view=` window is left, the notice shows |
| `quitting during the sunset is not blocked` | open the sunset, `close()` finishes |

- [ ] **Step 3: Run** `npx vitest run src/main/ritual-config.test.ts` and `npm run test:e2e`. Expected: the new tests FAIL.
- [ ] **Step 4: Wire `index.ts`:**
  - `signals: ritual.timerSignals` for the timer service.
  - Timer `broadcast`: call `ritual.timerChanged(snapshot)` **first**, then `broadcast('timerState', snapshot)`. The timer service swallows a broadcast error, which must not cost the user the end signal.
  - `onWake`: `timer.wake()`, then `ritual.wake()`.
  - `app.on('before-quit', () => ritual.closeNow())` **before** `installQuitGuard`, so that the confirmation is never under the sunset.
  - `config: resolveRitualConfig(app.isPackaged, process.env['POMODORO_TEST_RITUAL_CONFIG'])`.
- [ ] **Step 5: Adapt `timer.spec.ts`.** Where it takes `getAllWindows()[0]` or counts windows, filter to windows whose URL has no `view=`. The promise "only one timer window" stays; the count no longer includes the ritual.
- [ ] **Step 6: Run** `npm test && npm run typecheck && npm run lint && npm run test:e2e`. Expected: PASS.
- [ ] **Step 7: Commit** — `feat: end focus sessions with the ritual`

---

### Task 10: The chime

**Blocked on the owner:** only they can choose the sound, and Freesound requires an account to download originals.

**Files:**
- Create: `src/renderer/src/assets/sounds/session-end.mp3` (or `.ogg`, `.wav`), `src/renderer/src/assets/sounds/SOURCES.md`
- Modify: `src/renderer/src/screens/InvitationScreen.tsx` and its test

- [ ] **Step 1: Offer three candidates** from Freesound with the licence **CC0**: one soft strike with a natural decay, 2 to 5 s, no melody, no sharp attack. Give the owner the links and check the licence on each sound's own page.
- [ ] **Step 2: The owner listens, picks one, downloads it** and puts the file in place.
- [ ] **Step 3: Record it in `SOURCES.md`:** file name, title, author, source URL, licence, date checked.
- [ ] **Step 4: Write the failing tests** (stub `Audio`): `plays the chime once when the invitation appears` (once, also under `StrictMode`); `a reminder plays nothing`; `a chime that cannot play does not break the card` (`play()` rejects and the card still renders).
- [ ] **Step 5: Run** `npx vitest run src/renderer/src/screens/InvitationScreen.test.tsx`. Expected: FAIL.
- [ ] **Step 6: Implement.** Import the file with `?url&no-inline`: the page's Content Security Policy allows media from `'self'` but not from `data:`.
- [ ] **Step 7: Run** the tests, then `npm run build && npm run preview` and hear it once. Expected: PASS, one chime, no CSP error in the console.
- [ ] **Step 8: Commit** — `feat: play a soft chime with the invitation`

---

### Task 11: Records and the checks only a person can do

**Files:**
- Create: `docs/adr/0004-show-the-session-end-ritual-in-two-windows.md`, `docs/features/session-end-ritual/verification.md`
- Modify: `docs/features/focus-timer-core/spec.md`, `docs/features/focus-timer-core/verification.md`, `docs/roadmap.md`, `docs/architecture-map.md`, `CLAUDE.md`

- [ ] **Step 1: ADR-0004**, in the format of `docs/adr/0002-*.md`: the three approaches from the spec, the choice, the window options and results from Task 1.
- [ ] **Step 2: Amend the `focus-timer-core` spec** with dated notes that point to the design: AC-05 and AC-13 (the ritual replaces the notification at the end of a focus session), AC-06 (no Dock bounce then; the rule about the timer window stands), §6 phase-end latency (measured to the invitation; the fallback may take 3 s). In its `verification.md`, check 4 expects the invitation instead of the notification and bounce.
- [ ] **Step 3: Roadmap:** resolve D1 with a link to ADR-0004, and D4 for the chime. Leave step 5 as it is until the owner accepts the ritual. **Architecture map and `CLAUDE.md`:** one line each on `src/shared/ritual.ts`, the controller and the `?view=` windows.
- [ ] **Step 4: Write `verification.md`** as a checklist with result and date columns: typing while the invitation appears; a full-screen app; another Space; a second display; unplugging it; a locked screen at the session's end; sleep while the invitation waits; a click on the desktop beside the card; VoiceOver with the invitation and the sunset; reduced motion; both colour schemes; quiet mode on a real call; ⌘Q during the sunset; blocked notifications in quiet mode.
- [ ] **Step 5: Run** `npm run format:check`. Expected: PASS for the files touched.
- [ ] **Step 6: Commit** — `docs: record the session-end ritual and its checks`
- [ ] **Step 7: The owner** goes through the checklist in the packaged app (`npm run dist:mac`), judges the sunset's pace, and uses the ritual for several working days. The sign of failure to watch for is closing the invitation by reflex.
