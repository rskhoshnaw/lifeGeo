import { useCallback, useEffect, useState } from 'react'
import { ApiError, errorMessage } from '../api/admin.ts'

/** Why a read failed: no answer from the server, no right to read it, or something else. */
export type LoadProblem = 'network' | 'forbidden' | 'other'
export const problemOf = (e: unknown): LoadProblem => (!(e instanceof ApiError) ? 'network' : e.status === 403 ? 'forbidden' : 'other')

// Loads data on mount and on reload(); keeps the last error as a readable message.
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState<LoadProblem | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    load().then(
      (value) => active && (setData(value), setError(null), setProblem(null)),
      (e: unknown) => active && (setError(errorMessage(e)), setProblem(problemOf(e))),
    )
    return () => {
      active = false
    }
  }, [load, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { data, error, problem, reload }
}

// Runs one action at a time; returns its error message, if any, for display.
export function useAction(after: () => void = () => {}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)   // the server's own word for the reason, when a page offers a way out of it
  const run = async <T,>(action: () => Promise<T>): Promise<T | undefined> => {
    if (busy) return undefined
    setBusy(true)
    setError(null)
    setCode(null)
    try {
      const result = await action()
      after()
      return result
    } catch (e) {
      setError(errorMessage(e))
      setCode(e instanceof ApiError ? e.code : null)
      return undefined
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, code, run }
}
