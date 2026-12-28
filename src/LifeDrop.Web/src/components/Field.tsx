import { cloneElement, useId, type ReactElement } from 'react'

interface Control { id?: string; 'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }

/** A field with its name above it (step 5.144). The name is the control's own aria-label, so what is seen and what a screen reader says are always the same words.
 *  `problem`: why the value cannot be used; it stands under the field and the field is marked as wrong. */
export function Field({ children, wide = false, problem }: { children: ReactElement<Control>; wide?: boolean; problem?: string | null }) {
  const own = useId()
  const id = children.props.id ?? own
  return (
    <div className={`field ${wide ? 'field-wide' : ''}`}>
      <label htmlFor={id}>{children.props['aria-label']}</label>
      {cloneElement(children, problem ? { id, 'aria-invalid': true, 'aria-describedby': `${id}-problem` } : { id })}
      {problem && <span role="alert" id={`${id}-problem`} className="text-red-700">{problem}</span>}
    </div>
  )
}
