import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Field } from './Field.tsx'

describe('Field', () => {
  it('shows the name of the control above it and ties the two together', () => {
    render(<Field><input aria-label="Amount" /></Field>)
    const name = screen.getByText('Amount')
    expect(name.tagName).toBe('LABEL')
    expect(name).toHaveAttribute('for', screen.getByRole('textbox', { name: 'Amount' }).id)
  })
  it('keeps the id a control already has', () => {
    render(<Field><input id="phone" aria-label="Phone" /></Field>)
    expect(screen.getByText('Phone')).toHaveAttribute('for', 'phone')
  })
})
