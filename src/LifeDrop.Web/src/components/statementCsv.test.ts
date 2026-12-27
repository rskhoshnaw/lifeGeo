import { describe, expect, it } from 'vitest'
import { statementCsv } from './statementCsv.ts'

// Plan step 5.133: the CSV has one row per line, the running balance, and escapes a note that starts like a formula.
describe('statement CSV (step 5.133)', () => {
  it('writes the lines in order with the balance after each', () => {
    const csv = statementCsv(
      [
        { at: '2026-12-01T08:00:00.000Z', currency: 'IQD', kind: 'invoice', amount: 9000, running: 9000, orderId: 'o1', paymentId: null, note: null },
        { at: '2026-12-02T08:00:00.000Z', currency: 'IQD', kind: 'payment', amount: -5000, running: 4000, orderId: null, paymentId: 'p1', note: '=cash, "first"' },
      ],
      (kind) => kind,
    )
    expect(csv.startsWith('﻿')).toBe(true)
    const rows = csv.slice(1).trimEnd().split('\n')
    expect(rows[0]).toBe('at,currency,kind,amount,balance,order id,payment id,note')
    expect(rows[1]).toBe('2026-12-01T08:00:00.000Z,IQD,invoice,9000,9000,o1,,')
    expect(rows[2]).toBe('2026-12-02T08:00:00.000Z,IQD,payment,-5000,4000,,p1,"\'=cash, ""first"""')
  })
})
