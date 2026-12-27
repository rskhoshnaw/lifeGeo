import { describe, expect, it } from 'vitest'
import { bonusOverLimit } from './productView.ts'

// Owner request 2026-12-27: the same rule as the server's BonusRules.IsOverLimit.
describe('bonusOverLimit', () => {
  it.each([
    [2, 20, 10, false],   // exactly 10 %
    [3, 20, 10, true],    // 15 % is over 10 %
    [0, 20, 10, false],   // no bonus
    [5, 20, null, false], // no limit set
    [5, 20, undefined, false],
  ])('bonus %d of %d with limit %s → %s', (bonus, quantity, percent, expected) => {
    expect(bonusOverLimit(bonus, quantity, percent as number | null | undefined)).toBe(expected)
  })
})
