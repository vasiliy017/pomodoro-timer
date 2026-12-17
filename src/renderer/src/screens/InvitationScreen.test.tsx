import { fireEvent, render, screen } from '@testing-library/react'
import { useReducedMotion } from 'motion/react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { RitualSnapshot } from '@shared/ritual'
import { useRitualState, type RitualState } from '../hooks/useRitualState'
import { InvitationScreen } from './InvitationScreen'

vi.mock('../hooks/useRitualState', () => ({ useRitualState: vi.fn() }))
vi.mock('motion/react', () => ({ useReducedMotion: vi.fn() }))

const hook = vi.mocked(useRitualState)
const reducedMotion = vi.mocked(useReducedMotion)
let send: Mock<RitualState['send']>

function snapshot(overrides: Partial<RitualSnapshot> = {}): RitualSnapshot {
  return { stage: 'invitation', quiet: false, remindersShown: 0, sunsetMs: 30_000, ...overrides }
}

function show(ritual: RitualSnapshot | null) {
  hook.mockReturnValue({ ritual, send })
  return render(<InvitationScreen />)
}

const ember = (container: HTMLElement) => container.querySelector('.ember')

beforeEach(() => {
  send = vi.fn<RitualState['send']>().mockResolvedValue(undefined)
  reducedMotion.mockReturnValue(false)
})

describe('InvitationScreen', () => {
  it('a click on the card opens the sunset', () => {
    show(snapshot())
    fireEvent.click(screen.getByRole('button', { name: /Focus session complete/ }))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ type: 'open' })
  })

  it('× dismisses without opening', () => {
    show(snapshot())
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({ type: 'close' })
  })

  it('shows the title and the invitation', () => {
    show(snapshot())
    expect(screen.getByText('Focus session complete')).toBeInTheDocument()
    expect(screen.getByText('Finish your thought, then come breathe')).toBeInTheDocument()
  })

  it('the card and × are two separate buttons', () => {
    show(snapshot())
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(2)
    for (const button of buttons) expect(button.querySelector('button')).toBeNull()
  })

  it('a reminder makes the ember inhale and leaves the text alone', () => {
    const { container, rerender } = show(snapshot())
    expect(ember(container)).not.toHaveClass('inhale')

    hook.mockReturnValue({ ritual: snapshot({ remindersShown: 1 }), send })
    rerender(<InvitationScreen />)
    const first = ember(container)
    expect(first).toHaveClass('inhale')
    expect(screen.getByText('Finish your thought, then come breathe')).toBeInTheDocument()

    hook.mockReturnValue({ ritual: snapshot({ remindersShown: 2 }), send })
    rerender(<InvitationScreen />)
    const second = ember(container)
    expect(second).toHaveClass('inhale')
    expect(second).not.toBe(first)
  })

  it('with reduced motion a reminder changes the text instead', () => {
    reducedMotion.mockReturnValue(true)
    const { container } = show(snapshot({ remindersShown: 1 }))
    expect(ember(container)).not.toHaveClass('inhale')
    expect(screen.getByText('Still here, whenever you’re ready')).toBeInTheDocument()
    expect(screen.queryByText('Finish your thought, then come breathe')).toBeNull()
  })

  it('with reduced motion the text stays until a reminder comes', () => {
    reducedMotion.mockReturnValue(true)
    show(snapshot())
    expect(screen.getByText('Finish your thought, then come breathe')).toBeInTheDocument()
  })

  it.each(['sunset', 'idle'] as const)('fades out once the stage has moved on (%s)', (stage) => {
    const { container } = show(snapshot({ stage }))
    expect(container.firstElementChild).toHaveClass('leaving')
  })

  it('does not fade out while the invitation is showing', () => {
    const { container } = show(snapshot())
    expect(container.firstElementChild).not.toHaveClass('leaving')
  })

  it('renders nothing before the first state', () => {
    const { container } = show(null)
    expect(container).toBeEmptyDOMElement()
  })
})
