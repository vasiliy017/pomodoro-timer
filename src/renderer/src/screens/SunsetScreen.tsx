import { useEffect, useId, useState, type CSSProperties, type MouseEvent } from 'react'
import { useReducedMotion } from 'motion/react'
import type { PhaseKind, TimerSnapshot } from '@shared/timer'
import { Button } from '../components/ui/Button'
import { useRitualState } from '../hooks/useRitualState'
import { useTimerState } from '../hooks/useTimerState'
import styles from './SunsetScreen.module.css'

const EARLY_LINE = 'That’s enough for now'

const BREAK_NAMES: Record<Exclude<PhaseKind, 'focus'>, string> = {
  shortBreak: 'Short break',
  longBreak: 'Long break'
}

function breakText(phase: keyof typeof BREAK_NAMES, durationMs: number): string {
  const minutes = Math.round(durationMs / 60_000)
  return `${BREAK_NAMES[phase]}, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
}

/**
 * The exhale after a focus session: the work dims, the sun sets for `sunsetMs`, then the break is
 * offered. It fills a transparent window over one display. Esc and × leave at any time; a click on
 * the dimmed area does nothing.
 */
export function SunsetScreen() {
  const { ritual, send: sendRitual } = useRitualState()
  const { snapshot, send: sendTimer } = useTimerState()
  const reduceMotion = useReducedMotion()
  const [sunIsDown, setSunIsDown] = useState(false)

  const sunsetMs = ritual?.sunsetMs
  const showing = ritual?.stage === 'sunset'

  // Depends on plain values, so a new snapshot with the same ones does not restart the wait.
  useEffect(() => {
    if (!showing) return
    const timeout = setTimeout(() => setSunIsDown(true), sunsetMs)
    return () => clearTimeout(timeout)
  }, [showing, sunsetMs])

  // On the window, because until the ending nothing in the scene has focus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void sendRitual({ type: 'close' })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sendRitual])

  if (!ritual) return null

  return (
    <div className={showing ? styles.sunset : `${styles.sunset} ${styles.leaving}`}>
      <div className={styles.veil} />
      <div
        className={styles.scene}
        data-still={reduceMotion ? '' : undefined}
        style={{ '--sunset-duration': `${ritual.sunsetMs}ms` } as CSSProperties}
      >
        <div className={styles.night} />
        <div className={styles.sun} />
        <div className={styles.hill} />
        {sunIsDown && snapshot ? (
          <Ending
            snapshot={snapshot}
            onStartBreak={() => void sendTimer('start')}
            onClose={() => void sendRitual({ type: 'close' })}
          />
        ) : (
          <p className={styles.earlyLine}>{EARLY_LINE}</p>
        )}
        <button
          type="button"
          className={styles.leave}
          aria-label="Leave"
          onClick={() => void sendRitual({ type: 'close' })}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
    </div>
  )
}

interface EndingProps {
  snapshot: TimerSnapshot
  onStartBreak(): void
  onClose(): void
}

/**
 * Offers the break, or only a way out when the timer has none ready (the session ran past
 * midnight). Focus moves to the button, and the text describes it, so a screen reader says both.
 */
function Ending({ snapshot: { phase, durationMs }, onStartBreak, onClose }: EndingProps) {
  const textId = useId()
  const noBreak = phase === 'focus'
  const act = noBreak ? onClose : onStartBreak

  return (
    <div className={styles.ending}>
      <p id={textId} className={styles.endingText}>
        {noBreak ? 'Focus session complete' : breakText(phase, durationMs)}
      </p>
      <Button
        variant="primary"
        className={styles.action}
        aria-describedby={textId}
        autoFocus
        // The second click of a double-click is dropped, as on the timer screen (AC-02).
        onClick={(event: MouseEvent) => {
          if (event.detail <= 1) act()
        }}
      >
        {noBreak ? 'Close' : 'Start break'}
      </Button>
    </div>
  )
}
