import { COOPERATES_COLOR, customerDotColor, customerProperties, NOT_COOPERATES_COLOR } from './customerColors.ts'

describe('customer colours on the maps (step 5.96)', () => {
  it('is green for a cooperating customer, red for the others, and a customer not marked is red', () => {
    expect(customerDotColor).toEqual(['case', ['get', 'cooperates'], COOPERATES_COLOR, NOT_COOPERATES_COLOR])
    expect([COOPERATES_COLOR, NOT_COOPERATES_COLOR]).toEqual(['#16a34a', '#dc2626'])
    expect(customerProperties({ code: 'C1', name: 'Shifa', cooperates: true })).toEqual({ name: 'C1 · Shifa', cooperates: true })
    expect(customerProperties({ code: 'C2', name: 'Old' }).cooperates).toBe(false)
  })
})
