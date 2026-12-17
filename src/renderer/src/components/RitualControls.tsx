import { useLayoutEffect, useRef, type FocusEvent } from 'react'
import { Button } from './ui/Button'
import { Switch } from './ui/Switch'
import { useRitualState } from '../hooks/useRitualState'
import styles from './RitualControls.module.css'

/**
 * The timer window's way into the ritual: the Quiet mode switch, and, while the invitation waits,
 * the keyboard's way into the sunset (the invitation never takes the keyboard). Until the first
 * state arrives the switch row is laid out but invisible, so the timer's buttons do not move when
 * it does; hidden this way it is neither focusable nor in the accessibility tree.
 */
export function RitualControls() {
  const { ritual, send } = useRitualState()
  const quietRef = useRef<HTMLButtonElement>(null)
  const focusedBreath = useRef<HTMLElement | null>(null)

  // "Take a breath" removes itself. Focus would fall to <body>, so move it to the switch, which is
  // always there: the same handling as Reset and Skip in TimerScreen.
  useLayoutEffect(() => {
    const last = focusedBreath.current
    if (!last || last.isConnected) return
    focusedBreath.current = null
    if (document.activeElement === document.body) quietRef.current?.focus()
  })

  // Forgets the button once the User moves focus off it. A window blur leaves focus on it, so it
  // stays remembered; judged after the event, so a removed button is never forgotten mid-commit.
  function forgetBreath(event: FocusEvent<HTMLElement>) {
    const left = event.target
    queueMicrotask(() => {
      if (left.isConnected && document.activeElement !== left) focusedBreath.current = null
    })
  }

  return (
    <div className={styles.controls} style={ritual ? undefined : { visibility: 'hidden' }}>
      {ritual?.stage === 'invitation' && (
        <Button
          onFocus={(event) => (focusedBreath.current = event.target)}
          onBlur={forgetBreath}
          onClick={() => void send({ type: 'open' })}
        >
          Take a breath
        </Button>
      )}
      <Switch
        ref={quietRef}
        checked={ritual?.quiet ?? false}
        label="Quiet mode"
        description="Focus sessions end with a silent notification"
        onChange={(quiet) => void send({ type: 'setQuiet', quiet })}
      />
    </div>
  )
}
