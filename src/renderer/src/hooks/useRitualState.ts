import { useCallback, useEffect, useRef, useState } from 'react'
import type { RitualCommand, RitualSnapshot } from '@shared/ritual'

export interface RitualState {
  /** The newest snapshot to arrive, or null before the first one. */
  ritual: RitualSnapshot | null
  send(command: RitualCommand): Promise<void>
}

/**
 * The window's view of the ritual. A snapshot has no revision, so the newest one is the one that
 * arrived last: once an event or a command's answer has arrived, the slower first pull is dropped.
 */
export function useRitualState(): RitualState {
  const [ritual, setRitual] = useState<RitualSnapshot | null>(null)
  const arrived = useRef(false)

  const accept = useCallback((next: RitualSnapshot) => {
    arrived.current = true
    setRitual(next)
  }, [])

  useEffect(() => {
    let mounted = true
    // Subscribe first so no change between the pull and the subscription is missed.
    const unsubscribe = window.api.onRitualState(accept)
    void window.api.ritualGetState().then((result) => {
      if (mounted && result.ok && !arrived.current) accept(result.value)
    })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [accept])

  const send = useCallback(
    async (command: RitualCommand) => {
      const result = await window.api.ritualCommand(command)
      if (result.ok) accept(result.value)
    },
    [accept]
  )

  return { ritual, send }
}
