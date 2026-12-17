import { act, fireEvent, render, screen } from '@testing-library/react'
import { useReducedMotion } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { RitualSnapshot } from '@shared/ritual'
import { allowedControls, type PhaseKind, type TimerSnapshot } from '@shared/timer'
import { useRitualState, type RitualState } from '../hooks/useRitualState'
import { useTimerState, type TimerState } from '../hooks/useTimerState'
import { SunsetScreen } from './SunsetScreen'

vi.mock('../hooks/useRitualState', () => ({ useRitualState: vi.fn() }))
vi.mock('../hooks/useTimerState', () => ({ useTimerState: vi.fn() }))
vi.mock('motion/react', () => ({ useReducedMotion: vi.fn() }))

const SUNSET_MS = 30_000
const MIN = 60_000
const EARLY_LINE = 'That’s enough for now'

const ritualHook = vi.mocked(useRitualState)
const timerHook = vi.mocked(useTimerState)
const reducedMotion = vi.mocked(useReducedMotion)
let sendRitual: Mock<RitualState['send']>
let sendTimer: Mock<TimerState['send']>

function ritualSnap(overrides: Partial<RitualSnapshot> = {}): RitualSnapshot {
  return { stage: 'sunset', quiet: false, remindersShown: 0, sunsetMs: SUNSET_MS, ...overrides }
}

function timerSnap(phase: PhaseKind, minutes: number): TimerSnapshot {
  return {
    revision: 2,
    phase,
    status: 'ready',
    durationMs: minutes * MIN,
    remainingMs: minutes * MIN,
    endsAt: null,
    completedInCycle: 1,
    focusNumber: phase === 'focus' ? 2 : null,
    focusSessionsPerCycle: 4,
    notice: { kind: 'phaseEnded', endedPhase: 'focus', counted: true },
    controls: allowedControls(phase, 'ready')
  }
}

function provide(ritual: RitualSnapshot | null, timer: TimerSnapshot | null) {
  ritualHook.mockReturnValue({ ritual, send: sendRitual })
  timerHook.mockReturnValue({
    snapshot: timer,
    remainingMs: timer?.remainingMs ?? 0,
    send: sendTimer
  })
}

function show(timer: TimerSnapshot | null = timerSnap('shortBreak', 5), ritual = ritualSnap()) {
  provide(ritual, timer)
  return render(<SunsetScreen />)
}

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const button = (name: string) => screen.getByRole('button', { name })
const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' })

beforeEach(() => {
  vi.useFakeTimers()
  sendRitual = vi.fn<RitualState['send']>().mockResolvedValue(undefined)
  sendTimer = vi.fn<TimerState['send']>().mockResolvedValue(null)
  reducedMotion.mockReturnValue(false)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SunsetScreen', () => {
  it('shows the early line and no break button while the sun sets', () => {
    show()
    pass(2_000)
    expect(screen.getByText(EARLY_LINE)).toBeInTheDocument()
    pass(SUNSET_MS - 2_000 - 1)
    expect(screen.queryByRole('button', { name: 'Start break' })).toBeNull()
    expect(document.body).toHaveFocus()
  })

  it('offers the break when the sun has set, with focus on Start break', () => {
    show()
    pass(SUNSET_MS)
    expect(screen.getByText('Short break, 5 minutes')).toBeInTheDocument()
    expect(screen.queryByText(EARLY_LINE)).toBeNull()
    expect(button('Start break')).toHaveFocus()
    expect(button('Start break')).toHaveAccessibleDescription('Short break, 5 minutes')
  })

  it('names the long break with its length', () => {
    show(timerSnap('longBreak', 15))
    pass(SUNSET_MS)
    expect(screen.getByText('Long break, 15 minutes')).toBeInTheDocument()
  })

  it('says 1 minute in the singular', () => {
    show(timerSnap('shortBreak', 1))
    pass(SUNSET_MS)
    expect(screen.getByText('Short break, 1 minute')).toBeInTheDocument()
  })

  it('Start break sends the ordinary start command', () => {
    show()
    pass(SUNSET_MS)
    const start = button('Start break')

    fireEvent.click(start, { detail: 2 })
    expect(sendTimer).not.toHaveBeenCalled()
    // fireEvent returns false when a handler called preventDefault.
    expect(fireEvent.keyDown(start, { key: 'Enter', repeat: true })).toBe(false)

    fireEvent.click(start, { detail: 1 })
    expect(sendTimer).toHaveBeenCalledTimes(1)
    expect(sendTimer).toHaveBeenCalledWith('start')
    expect(sendRitual).not.toHaveBeenCalled()
  })

  it('with no break to offer it ends with Close', () => {
    show(timerSnap('focus', 25))
    pass(SUNSET_MS)
    expect(screen.getByText('Focus session complete')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start break' })).toBeNull()
    expect(button('Close')).toHaveFocus()

    fireEvent.click(button('Close'))
    expect(sendRitual).toHaveBeenCalledTimes(1)
    expect(sendRitual).toHaveBeenCalledWith({ type: 'close' })
    expect(sendTimer).not.toHaveBeenCalled()
  })

  it.each([
    ['before', 1_000],
    ['after', SUNSET_MS]
  ])('Esc and × leave at any time (%s the end)', (_, elapsed) => {
    show()
    pass(elapsed)
    pressEscape()
    expect(sendRitual).toHaveBeenCalledTimes(1)
    fireEvent.click(button('Leave'))
    expect(sendRitual).toHaveBeenCalledTimes(2)
    expect(sendRitual).toHaveBeenNthCalledWith(1, { type: 'close' })
    expect(sendRitual).toHaveBeenNthCalledWith(2, { type: 'close' })
  })

  it('a click on the dimmed area does nothing', () => {
    const { container } = show()
    const layers = container.querySelectorAll('.sunset, .veil')
    expect(layers).toHaveLength(2)
    for (const layer of layers) fireEvent.click(layer)
    expect(sendRitual).not.toHaveBeenCalled()
    expect(sendTimer).not.toHaveBeenCalled()
  })

  it('with reduced motion it shows a still dusk for the same time', () => {
    reducedMotion.mockReturnValue(true)
    const { container } = show()
    expect(container.querySelector('.scene')).toHaveAttribute('data-still')
    pass(SUNSET_MS - 1)
    expect(screen.queryByRole('button', { name: 'Start break' })).toBeNull()
    pass(1)
    expect(button('Start break')).toHaveFocus()
  })

  it('moves when motion is welcome, for as long as the snapshot says', () => {
    const { container } = show()
    const scene = container.querySelector<HTMLElement>('.scene')
    expect(scene).not.toHaveAttribute('data-still')
    expect(scene?.style.getPropertyValue('--sunset-duration')).toBe('30000ms')
  })

  it('fades out once the stage is idle', () => {
    const { container, rerender } = show()
    expect(container.firstElementChild).not.toHaveClass('leaving')
    pass(SUNSET_MS - 100)
    provide(ritualSnap({ stage: 'idle' }), timerSnap('shortBreak', 5))
    rerender(<SunsetScreen />)
    expect(container.firstElementChild).toHaveClass('leaving')
    // The ending does not pop up in a scene that is fading away.
    pass(100)
    expect(screen.queryByRole('button', { name: 'Start break' })).toBeNull()
  })

  it('new snapshots do not restart the sunset', () => {
    const { container, rerender } = show(null)
    const sun = container.querySelector('.sun')
    expect(sun).not.toBeNull()
    pass(20_000)
    provide(ritualSnap(), timerSnap('shortBreak', 5))
    rerender(<SunsetScreen />)
    expect(container.querySelector('.sun')).toBe(sun)
    pass(10_000)
    expect(button('Start break')).toHaveFocus()
  })

  it('waits for a timer snapshot that arrives after the end', () => {
    const { rerender } = show(null)
    pass(SUNSET_MS)
    expect(screen.getAllByRole('button')).toEqual([button('Leave')])
    provide(ritualSnap(), timerSnap('shortBreak', 5))
    rerender(<SunsetScreen />)
    expect(button('Start break')).toHaveFocus()
  })

  it('renders nothing before the first state', () => {
    provide(null, null)
    const { container } = render(<SunsetScreen />)
    expect(container).toBeEmptyDOMElement()
  })
})
