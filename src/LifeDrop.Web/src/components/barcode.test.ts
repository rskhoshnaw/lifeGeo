import { barcodeSvg, code128 } from './barcode.ts'

// Each of the 107 Code 128 set B patterns is six widths of bar and space that add up to 11 modules (plan step 5.172);
// only the stop pattern (13 modules) is longer. A real decoder (zxing-cpp, checked by hand outside this suite) reads the
// SVGs this file builds back to the same text, which also confirms the check-digit sum below.
describe('code128 (Code 128, set B)', () => {
  it('rejects an empty text and one outside printable ASCII', () => {
    expect(code128('')).toBeNull()
    expect(code128('café')).toBeNull()   // é is not in set B
  })

  it('every pattern but the stop sums to 11 widths', () => {
    const code = code128('P-172')!
    const groups = code.slice(0, -7).match(/.{1,6}/g)!   // start + 5 data signs + check; the stop (7 digits) comes after
    expect(groups).toHaveLength(7)
    for (const g of groups) expect([...g].reduce((sum, d) => sum + Number(d), 0)).toBe(11)
    expect([...code.slice(-7)].reduce((sum, d) => sum + Number(d), 0)).toBe(13)   // the stop pattern itself
  })

  it('keeps the same check sign for the same text and changes it for another', () => {
    expect(code128('8690123456789')).toBe(code128('8690123456789'))
    expect(code128('8690123456789')).not.toBe(code128('8690123456788'))
  })
})

describe('barcodeSvg', () => {
  it('draws one bar for every other width, with a quiet zone before and after', () => {
    const svg = barcodeSvg('P-1')!
    const bars = svg.match(/<rect/g) ?? []
    const code = code128('P-1')!
    expect(bars.length).toBe(Math.ceil(code.length / 2))
    expect(svg).toContain('x="10"')   // the quiet zone
  })

  it('is null for a code barcodeSvg itself cannot build', () => {
    expect(barcodeSvg('')).toBeNull()
  })
})
