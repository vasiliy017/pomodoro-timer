import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'
// Not inlined: the page's Content Security Policy allows media from 'self' but not from data:.
import chimeUrl from '../assets/sounds/session-end.mp3?url&no-inline'
import { useRitualState } from '../hooks/useRitualState'
import styles from './InvitationScreen.module.css'

const INVITATION = 'Finish your thought, then come breathe'
const REMINDER_TEXT = 'Still here, whenever you’re ready'

/** A chime that cannot play is ignored: it is never the only signal that the session ended. */
function playChime(): void {
  new Audio(chimeUrl).play().catch(() => {})
}

/**
 * The card that waits at the bottom of the screen once a focus session ends. It fills its own
 * small window, so it has a border instead of a shadow. A click opens the sunset; × closes it.
 * It rings a soft chime once, when the first state it sees is the invitation.
 */
export function InvitationScreen() {
  const { ritual, send } = useRitualState()
  const reduceMotion = useReducedMotion()
  const stage = ritual?.stage
  // Each invitation is a new page, so one look at the first stage decides the chime for good.
  // The ref survives StrictMode's doubled effects; reminders and later changes never ring it.
  const decided = useRef(false)
  useEffect(() => {
    if (stage === undefined || decided.current) return
    decided.current = true
    if (stage === 'invitation') playChime()
  }, [stage])
  if (!ritual) return null

  const { remindersShown } = ritual
  const reminded = remindersShown > 0
  // A reminder is the ember's breath. Without motion it is a change of words instead.
  const inhale = reminded && !reduceMotion
  const invitation = reminded && reduceMotion ? REMINDER_TEXT : INVITATION
  const classes = [styles.invitation, ritual.stage !== 'invitation' && styles.leaving]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes}>
      <div className={styles.surface}>
        <button type="button" className={styles.card} onClick={() => void send({ type: 'open' })}>
          {/* Keyed by the reminder count so each reminder mounts a fresh ember and replays the breath. */}
          <span
            key={remindersShown}
            className={inhale ? `${styles.ember} ${styles.inhale}` : styles.ember}
            aria-hidden="true"
          />
          <span className={styles.text}>
            <span className={styles.title}>Focus session complete</span>
            <span className={styles.invitationText}>{invitation}</span>
          </span>
        </button>
        <button
          type="button"
          className={styles.dismiss}
          aria-label="Dismiss"
          onClick={() => void send({ type: 'close' })}
        >
          <span className={styles.mark} aria-hidden="true">
            ×
          </span>
        </button>
      </div>
    </div>
  )
}
