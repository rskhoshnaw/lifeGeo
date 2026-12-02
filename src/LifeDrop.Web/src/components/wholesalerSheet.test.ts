import type { WholesalerOrder } from '../api/admin.ts'
import { maxLinkText, ordersCsv, ordersText, productsCsv, whatsappLink, whatsappNumber } from './wholesalerSheet.ts'

const order = {
  id: 'o1', number: '77', createdAt: '2026-10-05T06:00:00Z', status: 'placed', warehouseId: 'w', wholesalerName: 'W', customerId: 'c', customerCode: 'C1',
  customerName: 'Shifa', contactName: null, phone: '0750 111 2233', phone2: null, address: 'Main st', place: 'Erbil', currency: 'IQD', total: 5000, note: null,
  lines: [{ productCode: 'P1', productName: 'Paracetamol', unit: 'box', quantity: 3, unitPrice: 1000, lineTotal: 3000 }],
} as WholesalerOrder

describe('wholesaler sheet (step 5.111)', () => {
  it('turns a local phone number into a wa.me number', () => {
    expect(whatsappNumber('0750 111 2233')).toBe('9647501112233')
    expect(whatsappNumber('00964 750 111 2233')).toBe('9647501112233')
    expect(whatsappNumber('+964 750 111 2233')).toBe('9647501112233')
    expect(whatsappNumber('12')).toBeNull()
    expect(whatsappNumber(null)).toBeNull()
  })

  it('never carries prices', () => {
    const csv = ordersCsv([order])
    expect(csv).toContain('Paracetamol')
    expect(csv).not.toContain('1000')
    expect(csv).not.toContain('5000')
    expect(ordersText('T', [order])).not.toContain('5000')
    expect(productsCsv([{ code: 'P1', name: 'X', unit: 'box', scientificName: null, manufacturer: null }])).toContain('P1')
  })

  it('puts the whole text in the link, or only the title when it is too long', () => {
    const short = whatsappLink('0750 111 2233', 'hello', 'T', 'attached')
    expect(short?.short).toBe(false)
    expect(short?.href).toBe('https://wa.me/9647501112233?text=hello')
    const long = whatsappLink('0750 111 2233', 'x'.repeat(maxLinkText + 1), 'T', 'attached')
    expect(long?.short).toBe(true)
    expect(decodeURIComponent(long!.href.split('text=')[1])).toBe('T\nattached')
    expect(whatsappLink(null, 'hello', 'T', 'a')).toBeNull()
  })
})
