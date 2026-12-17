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

  return (
    <div className={styles.controls} style={ritual ? undefined : { visibility: 'hidden' }}>
      {ritual?.stage === 'invitation' && (
        <Button onClick={() => void send({ type: 'open' })}>Take a breath</Button>
      )}
      <Switch
        checked={ritual?.quiet ?? false}
        label="Quiet mode"
        description="Focus sessions end with a silent notification"
        onChange={(quiet) => void send({ type: 'setQuiet', quiet })}
      />
    </div>
  )
}
