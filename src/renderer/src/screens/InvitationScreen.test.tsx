import { StrictMode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { useReducedMotion } from 'motion/react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { RitualSnapshot } from '@shared/ritual'
import { useRitualState, type RitualState } from '../hooks/useRitualState'
import { InvitationScreen } from './InvitationScreen'

vi.mock('../hooks/useRitualState', () => ({ useRitualState: vi.fn() }))
vi.mock('motion/react', () => ({ useReducedMotion: vi.fn() }))

const hook = vi.mocked(useRitualState)
const reducedMotion = vi.mocked(useReducedMotion)
let send: Mock<RitualState['send']>
let play: Mock<() => Promise<void>>
/** The URL of every `Audio` the screen has made. */
let made: string[]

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
  // jsdom cannot play media: it logs "not implemented" and returns nothing.
  play = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  made = []
  vi.stubGlobal(
    'Audio',
    class {
      constructor(src: string) {
        made.push(src)
      }
      play = play
    }
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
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

  describe('the chime', () => {
    it('plays the chime once when the invitation appears', () => {
      show(snapshot())
      expect(play).toHaveBeenCalledTimes(1)
      expect(made).toHaveLength(1)
      expect(made[0]).toMatch(/session-end\.mp3/)
    })

    it('plays the chime once under StrictMode', () => {
      hook.mockReturnValue({ ritual: snapshot(), send })
      render(
        <StrictMode>
          <InvitationScreen />
        </StrictMode>
      )
      expect(play).toHaveBeenCalledTimes(1)
    })

    it('plays when the first state arrives after the page, and only then', () => {
      const { rerender } = show(null)
      expect(play).not.toHaveBeenCalled()

      hook.mockReturnValue({ ritual: snapshot(), send })
      rerender(<InvitationScreen />)
      expect(play).toHaveBeenCalledTimes(1)

      hook.mockReturnValue({ ritual: snapshot({ quiet: true }), send })
      rerender(<InvitationScreen />)
      expect(play).toHaveBeenCalledTimes(1)
    })

    it('a reminder plays nothing', () => {
      const { rerender } = show(snapshot())
      expect(play).toHaveBeenCalledTimes(1)

      hook.mockReturnValue({ ritual: snapshot({ remindersShown: 1 }), send })
      rerender(<InvitationScreen />)
      hook.mockReturnValue({ ritual: snapshot({ remindersShown: 2 }), send })
      rerender(<InvitationScreen />)
      expect(play).toHaveBeenCalledTimes(1)
    })

    it('plays nothing when the first state is not the invitation', () => {
      const { rerender } = show(snapshot({ stage: 'sunset' }))
      hook.mockReturnValue({ ritual: snapshot(), send })
      rerender(<InvitationScreen />)
      expect(play).not.toHaveBeenCalled()
    })

    it('plays nothing before the first state', () => {
      show(null)
      expect(play).not.toHaveBeenCalled()
      expect(made).toEqual([])
    })

    it('a chime that cannot play does not break the card', async () => {
      const rejection = Promise.reject(new DOMException('blocked', 'NotAllowedError'))
      // A plain function, not a mock: a mock attaches its own handler to what it returns, which
      // would hide a rejection the screen left unhandled.
      const handled = vi.spyOn(rejection, 'then')
      let plays = 0
      vi.stubGlobal(
        'Audio',
        class {
          play() {
            plays++
            return rejection
          }
        }
      )

      show(snapshot())
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(plays).toBe(1)
      expect(handled).toHaveBeenCalled()
      expect(screen.getByText('Focus session complete')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Dismiss' })).toBeInTheDocument()
    })
  })
})
