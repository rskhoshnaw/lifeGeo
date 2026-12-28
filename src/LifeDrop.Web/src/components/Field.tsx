import { cloneElement, useId, type ReactElement } from 'react'

/** A field with its name above it (step 5.144). The name is the control's own aria-label, so what is seen and what a screen reader says are always the same words. */
export function Field({ children, wide = false }: { children: ReactElement<{ id?: string; 'aria-label'?: string }>; wide?: boolean }) {
  const own = useId()
  const id = children.props.id ?? own
  return (
    <div className={`field ${wide ? 'field-wide' : ''}`}>
      <label htmlFor={id}>{children.props['aria-label']}</label>
      {cloneElement(children, { id })}
    </div>
  )
}
