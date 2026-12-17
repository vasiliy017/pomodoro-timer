import type { ComponentPropsWithRef } from 'react'
import { dropHeldKey } from './heldKey'
import styles from './Button.module.css'

interface ButtonProps extends ComponentPropsWithRef<'button'> {
  variant?: 'primary' | 'secondary'
}

/** The app's button. Primary for the one main action on a screen, secondary for the rest. */
export function Button({
  variant = 'secondary',
  className,
  type = 'button',
  onKeyDown,
  ...props
}: ButtonProps) {
  const classes = [styles.button, styles[variant], className].filter(Boolean).join(' ')
  return (
    <button
      type={type}
      className={classes}
      onKeyDown={(event) => {
        dropHeldKey(event)
        onKeyDown?.(event)
      }}
      {...props}
    />
  )
}
