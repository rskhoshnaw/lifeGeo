import { placement } from './nav.ts'

// The address of a page: #/<id>, with the ids of the menu. The part after # never goes to the server, so no server route is needed and an old link opens the start page.
export const pageHash = (id: string) => `#/${id}`

export function pageFromHash(hash: string): string | null {
  const id = /^#\/(\w+)$/.exec(hash)?.[1]
  return id && (id === 'notifications' || Object.hasOwn(placement, id)) ? id : null
}
