import { costsFromText } from './costCsv.ts'
import { lineAmount, parsePrice, parseQuantity } from './quantity.ts'

describe('numbers of purchasing', () => {
  it('reads quantities with up to three decimals', () => {
    expect(['', '0', '2.5', '1.125', '1.1255', '-1', 'x'].map(parseQuantity)).toEqual([0, 0, 2.5, 1.125, null, null, null])
  })
  it('reads the dot of a dollar price as the decimal mark, also with three decimals', () => {
    expect(['0.125', '8.125', '۸٫۱۲۵', '1.25', '1,250', '12.5'].map((x) => parsePrice(x, 'USD'))).toEqual([0.125, 8.125, 8.125, 1.25, 1250, 12.5])
    expect(['10.440', '0.125', '5.5', ''].map((x) => parsePrice(x, 'IQD'))).toEqual([10440, 125, null, null])
  })
  it('multiplies without binary noise', () => {
    expect([lineAmount(3, 0.1), lineAmount(1.005, 100), lineAmount(7, 133.33)]).toEqual([0.3, 100.5, 933.31])
  })
})

describe('a list of costs', () => {
  it('reads typed lines, Persian digits and a file with titles, and names what it cannot read', () => {
    expect(costsFromText('P-1, 750\nP-2؛ ۱۲۵٫۵\nP-3\nP-4, x')).toEqual({ rows: [{ code: 'P-1', cost: 750 }, { code: 'P-2', cost: 125.5 }], bad: [3, 4] })
    expect(costsFromText('name,code,cost\n"Vitamin, big",P-1,750')).toEqual({ rows: [{ code: 'P-1', cost: 750 }], bad: [] })
    expect(costsFromText('P-1, 1,250').bad).toEqual([1])   // thousands marks would be read as another column
  })
})
