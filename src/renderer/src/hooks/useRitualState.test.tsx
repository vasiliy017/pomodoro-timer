import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api } from '@shared/ipc'
import type { Result } from '@shared/result'
import type { RitualSnapshot } from '@shared/ritual'
import { useRitualState } from './useRitualState'

function snap(overrides: Partial<RitualSnapshot> = {}): RitualSnapshot {
  return { stage: 'idle', quiet: false, remindersShown: 0, sunsetMs: 30_000, ...overrides }
}

let push: (snapshot: RitualSnapshot) => void
let resolveGetState: (result: Result<RitualSnapshot>) => void
let unsubscribe: ReturnType<typeof vi.fn>
let api: {
  onRitualState: ReturnType<typeof vi.fn>
  ritualGetState: ReturnType<typeof vi.fn>
  ritualCommand: ReturnType<typeof vi.fn>
}

/** Lets pending promise callbacks (the getState reply) run inside act. */
async function flush() {
  await act(async () => {
    await Promise.resolve()
  })
}

beforeEach(() => {
  unsubscribe = vi.fn()
  api = {
    onRitualState: vi.fn((listener: (snapshot: RitualSnapshot) => void) => {
      push = (snapshot) => act(() => listener(snapshot))
      return unsubscribe
    }),
    ritualGetState: vi.fn(
      () => new Promise<Result<RitualSnapshot>>((resolve) => (resolveGetState = resolve))
    ),
    ritualCommand: vi.fn()
  }
  window.api = api as unknown as Api
})

describe('useRitualState', () => {
  it('starts null, then shows the pulled state', async () => {
    const { result } = renderHook(() => useRitualState())
    expect(result.current.ritual).toBeNull()
    resolveGetState({ ok: true, value: snap({ stage: 'invitation' }) })
    await flush()
    expect(result.current.ritual?.stage).toBe('invitation')
  })

  it('an event beats a pull that answers later', async () => {
    const { result } = renderHook(() => useRitualState())
    push(snap({ stage: 'sunset' }))
    resolveGetState({ ok: true, value: snap({ stage: 'invitation' }) })
    await flush()
    expect(result.current.ritual?.stage).toBe('sunset')
  })

  it("a command's answer beats a pull that answers later", async () => {
    const { result } = renderHook(() => useRitualState())
    api.ritualCommand.mockResolvedValue({ ok: true, value: snap({ stage: 'sunset' }) })
    await act(async () => {
      await result.current.send({ type: 'open' })
    })
    resolveGetState({ ok: true, value: snap({ stage: 'invitation' }) })
    await flush()
    expect(result.current.ritual?.stage).toBe('sunset')
  })

  it('a failed pull leaves the state null without throwing', async () => {
    const { result } = renderHook(() => useRitualState())
    resolveGetState({ ok: false, error: 'boom' })
    await flush()
    expect(result.current.ritual).toBeNull()
  })

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useRitualState())
    unmount()
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('send passes the command to the bridge and applies the answer', async () => {
    const { result } = renderHook(() => useRitualState())
    api.ritualCommand.mockResolvedValue({ ok: true, value: snap({ quiet: true }) })
    await act(async () => {
      await result.current.send({ type: 'setQuiet', quiet: true })
    })
    expect(api.ritualCommand).toHaveBeenCalledWith({ type: 'setQuiet', quiet: true })
    expect(result.current.ritual?.quiet).toBe(true)
  })

  it('a failed command keeps the held state', async () => {
    const { result } = renderHook(() => useRitualState())
    push(snap({ stage: 'invitation' }))
    api.ritualCommand.mockResolvedValue({ ok: false, error: 'boom' })
    await act(async () => {
      await result.current.send({ type: 'close' })
    })
    expect(result.current.ritual?.stage).toBe('invitation')
  })
})
