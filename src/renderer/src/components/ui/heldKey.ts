import type { KeyboardEvent } from 'react'

/**
 * A held Enter auto-repeats keydown, and each repeat clicks the focused button again — on a
 * timer control at the new revision, or on whatever button took focus after the first press,
 * such as a dialog's Cancel (AC-02). Only the first press counts; Space is covered too.
 */
export function dropHeldKey(event: KeyboardEvent) {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
}
