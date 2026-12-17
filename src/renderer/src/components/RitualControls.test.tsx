import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { RitualSnapshot } from '@shared/ritual'
import { useRitualState, type RitualState } from '../hooks/useRitualState'
import { RitualControls } from './RitualControls'

vi.mock('../hooks/useRitualState', () => ({ useRitualState: vi.fn() }))

const hook = vi.mocked(useRitualState)
let send: Mock<RitualState['send']>

function snapshot(overrides: Partial<RitualSnapshot> = {}): RitualSnapshot {
  return { stage: 'idle', quiet: false, remindersShown: 0, sunsetMs: 30_000, ...overrides }
}

function show(ritual: RitualSnapshot | null) {
  hook.mockReturnValue({ ritual, send })
  return render(<RitualControls />)
}

beforeEach(() => {
  send = vi.fn<RitualState['send']>().mockResolvedValue(undefined)
})

describe('RitualControls', () => {
  it('holds the switch row invisibly before the first state', () => {
    const { container } = show(null)
    // The row is laid out, so the timer's buttons do not move when the state arrives.
    expect(container).not.toBeEmptyDOMElement()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('keeps the same switch element when the first state arrives', () => {
    const { container, rerender } = show(null)
    const held = container.querySelector('[role="switch"]')
    expect(held).not.toBeNull()

    hook.mockReturnValue({ ritual: snapshot(), send })
    rerender(<RitualControls />)
    expect(screen.getByRole('switch', { name: 'Quiet mode' })).toBe(held)
  })

  it('shows the Quiet mode switch with its description, following the state', () => {
    show(snapshot({ quiet: true }))
    const quiet = screen.getByRole('switch', { name: 'Quiet mode' })
    expect(quiet).toHaveAttribute('aria-checked', 'true')
    expect(quiet).toHaveAccessibleDescription('Focus sessions end with a silent notification')
  })

  it('the switch turns quiet mode on, and then off', () => {
    const { rerender } = show(snapshot())
    fireEvent.click(screen.getByRole('switch'))
    expect(send).toHaveBeenLastCalledWith({ type: 'setQuiet', quiet: true })

    hook.mockReturnValue({ ritual: snapshot({ quiet: true }), send })
    rerender(<RitualControls />)
    fireEvent.click(screen.getByRole('switch'))
    expect(send).toHaveBeenLastCalledWith({ type: 'setQuiet', quiet: false })
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each(['idle', 'sunset'] as const)('has no Take a breath in stage %s', (stage) => {
    show(snapshot({ stage }))
    expect(screen.queryByRole('button', { name: 'Take a breath' })).toBeNull()
  })

  it('Take a breath is there while the invitation waits, and opens the sunset', () => {
    show(snapshot({ stage: 'invitation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Take a breath' }))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ type: 'open' })
  })

  it('adds no status element: the timer screen notice is the only one', () => {
    show(snapshot({ stage: 'invitation', quiet: true }))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
