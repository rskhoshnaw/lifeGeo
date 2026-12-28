import { cloneElement, useId, type ReactElement } from 'react'
import { useOwnCheck } from './fieldCheck.ts'

interface Control { id?: string; 'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }

/** A field with its name above it (step 5.144). The name is the control's own aria-label, so what is seen and what a screen reader says are always the same words.
 *  `problem`: why the value cannot be used; it stands under the field and the field is marked as wrong. A field with `required`, `minLength`, `type="email"` … says its own problem. */
export function Field({ children, wide = false, problem }: { children: ReactElement<Control>; wide?: boolean; problem?: string | null }) {
  const made = useId()
  const id = children.props.id ?? made
  const { own, handlers } = useOwnCheck()
  const shown = problem ?? own
  return (
    <div className={`field ${wide ? 'field-wide' : ''}`} {...handlers}>
      <label htmlFor={id}>{children.props['aria-label']}</label>
      {cloneElement(children, shown ? { id, 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : { id })}
      {shown && <span role="alert" id={`${id}-problem`} className="text-red-700">{shown}</span>}
    </div>
  )
}
