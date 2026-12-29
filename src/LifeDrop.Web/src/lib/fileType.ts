// Which file the lists of the panel are saved as, on this computer (plan step 5.175). CSV unless somebody chose Excel.
const key = 'lifedrop.fileType'
export type FileType = 'csv' | 'xlsx'
export function fileType(): FileType {
  try { return localStorage.getItem(key) === 'xlsx' ? 'xlsx' : 'csv' } catch { return 'csv' }
}
export function setFileType(type: FileType) {
  try { localStorage.setItem(key, type) } catch { /* private window: it stays CSV */ }
}
