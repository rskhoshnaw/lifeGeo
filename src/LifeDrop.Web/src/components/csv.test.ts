import { customersFromCsv, doctorsFromCsv, parseCsv, placesFromCsv, productsFromCsv } from './csv.ts'
import starter from '../../../../docs/places-starter.csv?raw'

describe('CSV', () => {
  it('reads quotes, commas inside quotes, doubled quotes, CRLF and a byte order mark', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n\r\nlast,')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['last', '']])
    expect(parseCsv('a,"two\nlines"')).toEqual([['a', 'two\nlines']])
    expect(parseCsv('')).toEqual([])
  })

  it('turns the file into import rows: each kind needs the levels above it, others are dropped', () => {
    const text = [
      'kind,city,neighbourhood,street,name,name_ckb,name_ar,name_en,status',
      'city,,,,Erbil,هەولێر,أربيل,Erbil,active',
      'neighbourhood,Erbil,,,Ankawa,,,,',
      'STREET,Erbil,Ankawa,,Main Street,,,,inactive',
      'alley,Erbil,Ankawa,Main Street,Alley 1,,,,',
      'alley,Erbil,Ankawa,,Alley 2,,,,',
      'street,Erbil,,,No neighbourhood,,,,',
      'neighbourhood,,,,No city,,,,',
      'city,Erbil,Ankawa,,City with a neighbourhood,,,,',
      'road,Erbil,,,Bad kind,,,,',
      'city,,,,,,,,',
    ].join('\n')
    const rows = placesFromCsv(text)
    expect(rows.map((r) => [r.kind, r.name, r.city, r.neighbourhood, r.street, r.active])).toEqual([
      ['city', 'Erbil', null, null, null, true],
      ['neighbourhood', 'Ankawa', 'Erbil', null, null, true],
      ['street', 'Main Street', 'Erbil', 'Ankawa', null, false],
      ['alley', 'Alley 1', 'Erbil', 'Ankawa', 'Main Street', true],
      ['alley', 'Alley 2', 'Erbil', 'Ankawa', null, true],
    ])
    expect(rows[0]).toMatchObject({ nameCkb: 'هەولێر', nameAr: 'أربيل', nameEn: 'Erbil' })
  })

  it('reads an exported file again: id columns are ignored, a protected formula is restored, active=no hides', () => {
    const text = 'id,parent_id,kind,city,neighbourhood,street,name,name_ckb,name_ar,name_en,status,active\r\n'
      + 'u1,,city,Erbil,,,"Erbil, old",,,,active,\r\n'
      + "u2,u1,neighbourhood,Erbil,,,'=Hood,,,,,no\r\n"
      + "u3,u1,neighbourhood,Erbil,,,'normal,,,,,\r\n"
    expect(placesFromCsv(text).map((r) => [r.name, r.active])).toEqual([['Erbil, old', true], ['=Hood', false], ["'normal", true]])
  })

  it('reads the province of a city row only (step 5.82)', () => {
    const rows = placesFromCsv('kind,city,name,province\ncity,,Koya,Kurdistan\nneighbourhood,Koya,Hood,Kurdistan\ncity,,Plain,')
    expect(rows.map((r) => [r.name, r.province])).toEqual([['Koya', 'Kurdistan'], ['Hood', null], ['Plain', null]])
  })

  it('accepts a file with only some of the columns and refuses one without a header', () => {
    expect(placesFromCsv('kind,name\ncity,Zakho')).toEqual([
      { kind: 'city', name: 'Zakho', city: null, neighbourhood: null, street: null, nameCkb: null, nameAr: null, nameEn: null, province: null, active: true },
    ])
    expect(placesFromCsv('')).toEqual([])
    expect(placesFromCsv('name\nX')).toEqual([])
  })

  it('reads the starter file: seven cities with three names each and the Erbil neighbourhoods', () => {
    const rows = placesFromCsv(starter)
    const cities = rows.filter((r) => r.kind === 'city')
    expect(cities.map((r) => r.name)).toEqual(['Erbil', 'Sulaymaniyah', 'Duhok', 'Zakho', 'Kirkuk', 'Ranya', 'Mosul'])
    expect(cities.every((r) => r.nameCkb && r.nameAr && r.nameEn)).toBe(true)
    const hoods = rows.filter((r) => r.kind === 'neighbourhood')
    expect(hoods.length).toBe(6)
    expect(hoods.every((r) => r.city === 'Erbil' && r.nameCkb && r.nameAr)).toBe(true)
    expect(rows.length).toBe(13)   // no row of the file is dropped as invalid
  })
})

describe('doctorsFromCsv', () => {
  it('maps the columns, turns empty cells into null and yes/no into booleans', () => {
    const text = [
      'name,clinic_name,specialty,cooperates,dealer,class,phone,city,neighbourhood,latitude,longitude,notes,visitor_email',
      'Dr. Ali,Noor,neurology,yes,no,A,0750,Erbil,Ankawa,36.2201,43.9924,"a, b",rep@t.test',
      "Dr. Zana,,,,,,,,,,,'=cmd,",
      ',,,,,,,,,,,,',
    ].join('\n')
    const rows = doctorsFromCsv(text)
    expect(rows).toHaveLength(2)   // a completely empty line is dropped by the parser
    expect(rows[0]).toMatchObject({ name: 'Dr. Ali', clinicName: 'Noor', specialty: 'neurology', cooperates: true, dealer: false, customerClass: 'A', city: 'Erbil', latitude: 36.2201, longitude: 43.9924, notes: 'a, b', visitorEmail: 'rep@t.test' })
    expect(rows[1]).toMatchObject({ name: 'Dr. Zana', clinicName: null, cooperates: null, latitude: null, notes: '=cmd', visitorEmail: null })
    expect(doctorsFromCsv('')).toEqual([])
    expect(doctorsFromCsv('name,latitude\nDr. X,abc')[0]?.latitude).toBeNull()
  })
})

describe('customersFromCsv (step 5.172)', () => {
  it('reads a doctor list plus a type and a code', () => {
    const text = 'type,code,name,phone\nPharmacy,P-1,Shifa,0750\nWholesaler,,Big Wholesale,'
    const rows = customersFromCsv(text)
    expect(rows.map((r) => [r.type, r.code, r.name, r.phone])).toEqual([['Pharmacy', 'P-1', 'Shifa', '0750'], ['Wholesaler', null, 'Big Wholesale', null]])
  })
})

describe('productsFromCsv (step 5.172)', () => {
  it('reads the columns, a price with thousands commas, yes/no and an empty min stock', () => {
    const text = [
      'code,name,unit,currency,price,barcode,manufacturer,min_stock,tracks_expiry,name_ckb',
      'P-1,Syrup,box,IQD,"1,500",8690123456789,Acme,10,yes,شەرووپ',
      'P-2,No barcode,box,USD,5,,,,,',
    ].join('\n')
    const rows = productsFromCsv(text)
    expect(rows[0]).toMatchObject({ code: 'P-1', name: 'Syrup', price: 1500, barcode: '8690123456789', manufacturer: 'Acme', minStock: 10, tracksExpiry: true, nameCkb: 'شەرووپ' })
    expect(rows[1]).toMatchObject({ code: 'P-2', price: 5, minStock: null, tracksExpiry: null, barcode: null })
  })

  it('sends a bad min stock as -1, so the server can name the row instead of silently dropping it', () => {
    expect(productsFromCsv('code,name,min_stock\nP-1,X,abc')[0]).toMatchObject({ minStock: -1 })
  })
})
