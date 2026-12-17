import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Root } from './Root'

vi.mock('./App', () => ({ App: () => <p>timer app</p> }))
vi.mock('./screens/InvitationScreen', () => ({ InvitationScreen: () => <p>invitation screen</p> }))
vi.mock('./screens/SunsetScreen', () => ({ SunsetScreen: () => <p>sunset screen</p> }))

describe('Root', () => {
  it('renders the app when there is no ritual view', () => {
    render(<Root view={null} />)
    expect(screen.getByText('timer app')).toBeInTheDocument()
  })

  it('renders the invitation screen for the invitation view', () => {
    render(<Root view="invitation" />)
    expect(screen.getByText('invitation screen')).toBeInTheDocument()
    expect(screen.queryByText('timer app')).not.toBeInTheDocument()
  })

  it('renders the sunset screen for the sunset view', () => {
    render(<Root view="sunset" />)
    expect(screen.getByText('sunset screen')).toBeInTheDocument()
    expect(screen.queryByText('timer app')).not.toBeInTheDocument()
  })
})
