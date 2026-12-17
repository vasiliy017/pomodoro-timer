import { expect, it } from 'vitest'
import {
  createRitualState,
  DEFAULT_RITUAL_CONFIG,
  isRitualCommand,
  nextReminderAt,
  parseRitualView,
  ritualTransition,
  type RitualCommand,
  type RitualInput,
  type RitualState
} from './ritual'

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
  expect(step(createRitualState(), { ...ended, assistiveTech: true }).effects).toEqual([
    { kind: 'signal', notify: true, bounce: false }
  ])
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
it.each([
  ['invitation', invited],
  ['sunset', sunset]
])('close, quiet mode and a newer timer state end the %s', (_, make) => {
  for (const input of [
    cmd({ type: 'close' }),
    cmd({ type: 'setQuiet', quiet: true }),
    { kind: 'timerChanged', timerRevision: 3 } as const
  ]) {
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
  expect(step(invited(), { kind: 'tick' }, 60 * MIN).state).toMatchObject({
    remindersShown: 0,
    remindersHandled: 2
  })
})
it('the sunset has no reminders', () => expect(nextReminderAt(sunset(), C)).toBeNull())
it('a failed invitation falls back to both signals, a failed sunset to none', () => {
  expect(step(invited(), { kind: 'failed' })).toMatchObject({
    state: { stage: 'idle' },
    effects: [{ kind: 'signal', notify: true, bounce: true }]
  })
  expect(step(sunset(), { kind: 'failed' })).toMatchObject({
    state: { stage: 'idle' },
    effects: []
  })
})
it('a failed invitation that was already announced only bounces the Dock', () => {
  const s = step(createRitualState(), { ...ended, assistiveTech: true }).state
  expect(step(s, { kind: 'failed' }).effects).toEqual([
    { kind: 'signal', notify: false, bounce: true }
  ])
})
it.each([
  null,
  'open',
  {},
  { type: 'start' },
  { type: 'open', extra: 1 },
  { type: 'setQuiet' },
  { type: 'setQuiet', quiet: 1 }
])('rejects the payload %j', (v) => expect(isRitualCommand(v)).toBe(false))
it.each([{ type: 'open' }, { type: 'close' }, { type: 'setQuiet', quiet: false }])(
  'accepts the payload %j',
  (v) => expect(isRitualCommand(v)).toBe(true)
)
it('reads the view from the query', () => {
  expect(parseRitualView('?view=sunset')).toBe('sunset')
  expect(parseRitualView('?view=other')).toBeNull()
  expect(parseRitualView('')).toBeNull()
})
