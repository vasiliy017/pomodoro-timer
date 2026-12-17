import { useReducedMotion } from 'motion/react'
import { useRitualState } from '../hooks/useRitualState'
import styles from './InvitationScreen.module.css'

const INVITATION = 'Finish your thought, then come breathe'
const REMINDER_TEXT = 'Still here, whenever you’re ready'

/**
 * The card that waits at the bottom of the screen once a focus session ends. It fills its own
 * small window, so it has a border instead of a shadow. A click opens the sunset; × closes it.
 */
export function InvitationScreen() {
  const { ritual, send } = useRitualState()
  const reduceMotion = useReducedMotion()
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
