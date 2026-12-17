import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Switch } from './Switch'

describe('Switch', () => {
  it('is a switch named by its label', () => {
    render(<Switch checked={false} label="Quiet mode" onChange={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Quiet mode' })).toBeInTheDocument()
  })

  it.each([true, false])('reports checked=%s through aria-checked', (checked) => {
    render(<Switch checked={checked} label="Quiet mode" onChange={() => {}} />)
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', String(checked))
  })

  it.each([false, true])('a click from checked=%s calls onChange with the opposite', (checked) => {
    const onChange = vi.fn()
    render(<Switch checked={checked} label="Quiet mode" onChange={onChange} />)
    fireEvent.click(screen.getByRole('switch'))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(!checked)
  })

  // Each Enter repeat would click the switch again and flip it back and forth.
  it.each(['Enter', ' '])('drops auto-repeated %j keydowns and keeps the first press', (key) => {
    render(<Switch checked={false} label="Quiet mode" onChange={() => {}} />)
    const control = screen.getByRole('switch')
    // fireEvent returns false when a handler called preventDefault.
    expect(fireEvent.keyDown(control, { key, repeat: true })).toBe(false)
    expect(fireEvent.keyDown(control, { key, repeat: false })).toBe(true)
  })

  it('links the description with aria-describedby', () => {
    render(
      <Switch checked={false} label="Quiet mode" description="Stays silent" onChange={() => {}} />
    )
    expect(screen.getByRole('switch')).toHaveAccessibleDescription('Stays silent')
  })

  it('has no description link without a description', () => {
    render(<Switch checked={false} label="Quiet mode" onChange={() => {}} />)
    expect(screen.getByRole('switch')).not.toHaveAttribute('aria-describedby')
  })
})
