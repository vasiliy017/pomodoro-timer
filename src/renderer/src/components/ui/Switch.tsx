import { useId } from 'react'
import styles from './Switch.module.css'

interface SwitchProps {
  checked: boolean
  label: string
  description?: string
  onChange(checked: boolean): void
}

/**
 * An on/off setting that takes effect at once. A native button, so Space and Enter work. The state
 * shows in the knob's side as well as the track's colour.
 */
export function Switch({ checked, label, description, onChange }: SwitchProps) {
  const labelId = useId()
  const descriptionId = useId()

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={description ? descriptionId : undefined}
      className={styles.switch}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.track} aria-hidden="true">
        <span className={styles.knob} />
      </span>
      <span className={styles.text}>
        <span id={labelId} className={styles.label}>
          {label}
        </span>
        {description && (
          <span id={descriptionId} className={styles.description}>
            {description}
          </span>
        )}
      </span>
    </button>
  )
}
