import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App.tsx'
import { ApiClient } from '../api/client.ts'
import { ApiError, type AdminApi, type DocumentShare, type DocumentTemplate } from '../api/admin.ts'
import type { DocSheet } from '../components/documentData.ts'
import { DocumentTemplates } from '../components/DocumentTemplates.tsx'
import { DocumentSheet, PrintDialog } from '../components/DocumentSheet.tsx'
import { dress, letterheadOf, publicPage } from '../components/papers.ts'
import { SendPaper, shareState } from '../components/SendPaper.tsx'
import { SentPapers } from '../components/SentPapers.tsx'
import { answerAsk } from '../test-ask.ts'

const token = 'A'.repeat(43) + 'b'
const template = (over: Partial<DocumentTemplate> = {}): DocumentTemplate => ({ kind: 'all', title: null, legalName: null, address: null, phone: null, email: null, taxNumber: null, footer: null, logo: null, showLogo: null, showQr: null, showSignatures: null, ...over })
const doc = (over: Partial<DocSheet> = {}): DocSheet => ({ title: 'Invoice', number: '7 / 2026', date: '2026-12-20', party: 'C · Shifa', refs: [['Order', 'O-1']], columns: ['Product'], rows: [['Syrup']], totals: [['Total', '100 IQD']], note: null, signatures: ['Prepared by', 'Received by'], source: { kind: 'invoice', id: 'o1' }, phone: '0770 123 4567', ...over })
const api = (over: Record<string, unknown> = {}) => ({
  documentTemplates: async () => ({ templates: [template({ legalName: 'Life Trading', footer: 'Thank you' }), template({ kind: 'invoice', title: 'Tax invoice' })], mayChange: true }),
  documentChecks: vi.fn(async (_kind: string, ids: string[]) => ids.map((recordId) => ({ recordId, token }))), companyCard: async () => ({ name: 'Sample company' }),
  shareDocument: vi.fn(async () => ({ token, expiresAt: '' })), ...over,
}) as unknown as AdminApi

describe('the look of the papers (step 5.171)', () => {
  it('takes what a kind leaves empty from all papers, but not the title', () => {
    const head = letterheadOf([template({ title: 'x', legalName: 'A', showQr: true, footer: 'F' }), template({ kind: 'invoice', legalName: 'B', showQr: false })], 'invoice')
    expect([head.title, head.legalName, head.showQr, head.footer, head.showLogo]).toEqual([null, 'B', false, 'F', null])
  })

  it('asks once for the codes of many papers, and prints a plain paper when the server does not answer', async () => {
    const admin = api()
    const made = await dress(admin, [doc(), doc({ source: { kind: 'invoice', id: 'o2' } }), doc({ source: { kind: 'statement', id: 'c' } }), doc({ source: undefined })])
    expect(admin.documentChecks).toHaveBeenCalledTimes(1)
    expect(admin.documentChecks).toHaveBeenCalledWith('invoice', ['o1', 'o2'])
    expect(made.map((x) => x.check)).toEqual([`${window.location.origin}/#/check/${token}`, `${window.location.origin}/#/check/${token}`, null, null])
    const fails = () => Promise.reject(new ApiError(500, null))
    expect((await dress(api({ documentTemplates: fails, documentChecks: fails }), [doc()]))[0]).toMatchObject({ check: null, letter: { legalName: null } })
    const hidden = api({ documentTemplates: async () => ({ templates: [template({ showQr: false })], mayChange: false }) })
    await dress(hidden, [doc()])
    expect(hidden.documentChecks).not.toHaveBeenCalled()
  })

  it('puts the head, the foot and the code on the paper', async () => {
    render(<PrintDialog title="Invoice" admin={api()} company="t1" load={async () => [doc()]} onClose={() => {}} />)
    const sheet = await screen.findByRole('article', { name: 'Invoice 7 / 2026' })
    for (const text of ['Life Trading', 'Tax invoice', 'Thank you', 'Prepared by']) expect(sheet).toHaveTextContent(text)
    expect(within(sheet).getByRole('img', { name: 'QR code to check this paper' }).querySelector('svg')).not.toBeNull()
    render(<DocumentSheet doc={doc({ number: '8' })} company="Plain" letter={letterheadOf([template({ showSignatures: false, showLogo: false })], 'invoice')} />)
    expect(screen.getByRole('article', { name: 'Invoice 8' })).not.toHaveTextContent('Prepared by')
  })

  it('saves the look of one kind, and only shows it to who may not change it', async () => {
    const setDocumentTemplate = vi.fn(async () => {})
    const user = userEvent.setup()
    const kinds = [{ id: 'invoice' as const, label: 'Invoice' }]
    const { unmount } = render(<DocumentTemplates admin={api({ setDocumentTemplate })} company="Sample" kinds={kinds} onSaved={() => {}} />)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Kind of paper' }), 'invoice')
    const form = within(screen.getByRole('form', { name: 'Template details' }))
    expect(form.getByRole('textbox', { name: 'Legal name' })).toHaveAttribute('placeholder', 'Life Trading')
    await user.type(form.getByRole('textbox', { name: 'Text at the bottom' }), 'No returns')
    await user.selectOptions(form.getByRole('combobox', { name: 'Show the QR code' }), 'false')
    expect(screen.getByRole('article', { name: /^Invoice/ })).toHaveTextContent('No returns')
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull()
    await user.click(form.getByRole('button', { name: 'Save' }))
    expect(setDocumentTemplate).toHaveBeenCalledWith({ ...template({ kind: 'invoice', title: 'Tax invoice' }), footer: 'No returns', showQr: false })
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.')
    unmount()
    render(<DocumentTemplates admin={api({ documentTemplates: async () => ({ templates: [], mayChange: false }) })} company="Sample" kinds={kinds} onSaved={() => {}} />)
    expect(await screen.findByRole('textbox', { name: 'Legal name' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})

describe('sending a paper (step 5.171)', () => {
  it('makes a link and opens WhatsApp with it; the message is sent by the person', async () => {
    const admin = api()
    const user = userEvent.setup()
    render(<SendPaper admin={admin} doc={doc()} company="Life Trading" />)
    await user.click(screen.getByRole('button', { name: 'Send' }))
    const form = within(await screen.findByRole('dialog'))
    expect(form.getByRole('textbox', { name: 'Mobile / WhatsApp' })).toHaveValue('0770 123 4567')
    await user.click(form.getByRole('button', { name: 'Make the link' }))
    expect(admin.shareDocument).toHaveBeenCalledWith(expect.objectContaining({ kind: 'invoice', recordId: 'o1', channel: 'whatsapp', sentTo: '0770 123 4567', days: 30, paper: expect.objectContaining({ refs: [{ label: 'Order', value: 'O-1' }], rows: [['Syrup']] }) }))
    const link = await form.findByRole('link', { name: 'Open WhatsApp' })
    expect(link.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/9647701234567\?text=/)
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain(`/#/paper/${token}`)
  })

  it('refuses a wrong phone, writes an email, and is not offered for a paper without a record', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SendPaper admin={api()} doc={doc({ phone: '12' })} company="Life" />)
    await user.click(screen.getByRole('button', { name: 'Send' }))
    const form = within(await screen.findByRole('dialog'))
    expect(form.getByRole('button', { name: 'Make the link' })).toBeDisabled()
    await user.selectOptions(form.getByRole('combobox', { name: 'How' }), 'email')
    await user.type(form.getByRole('textbox', { name: 'Email' }), 'a@b.co')
    await user.click(form.getByRole('button', { name: 'Make the link' }))
    expect((await form.findByRole('link', { name: 'Open the mail program' })).getAttribute('href')).toMatch(/^mailto:a%40b\.co\?subject=Life/)
    rerender(<SendPaper admin={api()} doc={doc({ source: undefined })} company="Life" />)
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  })

  it('lists what was sent and closes a link', async () => {
    const share = (over: Partial<DocumentShare>): DocumentShare => ({ id: 's1', seq: 2, kind: 'invoice', title: 'Invoice', number: '7 / 2026', channel: 'whatsapp', sentTo: '+964770', sentBy: 's@t1', sentAt: '2026-12-20T08:00:00Z', expiresAt: '2999-01-01T00:00:00Z', opened: 0, lastOpenedAt: null, revokedAt: null, mine: true, ...over })
    expect([share({}), share({ expiresAt: '2020-01-01T00:00:00Z' }), share({ revokedAt: '2026-12-21T08:00:00Z' })].map((s) => shareState(s))).toEqual(['open', 'expired', 'closed'])
    const admin = { documentShares: async () => [share({}), share({ id: 's2', number: '8 / 2026', opened: 2, lastOpenedAt: '2026-12-21T08:00:00Z', revokedAt: '2026-12-22T08:00:00Z' })], closeDocumentShare: vi.fn(async () => {}) }
    const user = userEvent.setup()
    render(<SentPapers admin={admin as unknown as AdminApi} />)
    const table = await screen.findByRole('table', { name: 'Sent papers' })
    expect(table).toHaveTextContent('Not opened')
    expect(table).toHaveTextContent('Times: 2')
    expect(within(table).queryByRole('button', { name: 'Close the link 8 / 2026' })).toBeNull()
    await user.click(within(table).getByRole('button', { name: 'Close the link 7 / 2026' }))
    await answerAsk([])
    await waitFor(() => expect(admin.closeDocumentShare).toHaveBeenCalledWith('s1'))
  })
})

describe('pages that open without signing in (step 5.171)', () => {
  const open = (hash: string, answer: () => Response) => {
    sessionStorage.clear()
    window.location.hash = hash
    const fetcher = vi.fn(async () => answer())
    render(<App api={new ApiClient('https://api.test', fetcher as unknown as typeof fetch, sessionStorage)} />)
    return fetcher
  }
  afterEach(() => { window.location.hash = '' })
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

  it('knows only a whole secret', () => {
    expect(publicPage(`#/check/${token}`)).toEqual({ page: 'check', token })
    for (const bad of ['#/check/abc', `#/check/${token}x`, `#/orders/${token}`, `#/check/${token.slice(1)}<`]) expect(publicPage(bad)).toBeNull()
  })

  it('says what a scanned paper is now', async () => {
    const fetcher = open(`#/check/${token}`, () => json({ company: 'Life Trading', kind: 'invoice', number: '7 / 2026', date: '2026-12-20', currency: 'IQD', amount: 100, state: 'cancelled' }))
    const card = await screen.findByRole('article', { name: 'Check of a paper' })
    expect(card).toHaveTextContent('This paper is no longer valid')
    expect(card).toHaveTextContent('100 IQD')
    expect(fetcher).toHaveBeenCalledWith('https://api.test/public/document-check', expect.objectContaining({ method: 'POST', body: JSON.stringify({ token }) }))
  })

  it('shows a sent paper as text, and says when a link is over', async () => {
    const paper = { title: 'Invoice', number: '7', date: 'd', warning: null, party: 'P', partyLabel: null, refs: [], columns: ['A'], rows: [['<img src=x onerror=alert(1)>']], strong: null, totals: [], note: null, signatures: [] }
    open(`#/paper/${token}`, () => json({ company: 'Life Trading', kind: 'invoice', paper, letterhead: template({ kind: 'invoice', footer: 'Bye' }), sentAt: '', now: null }))
    const sheet = await screen.findByRole('article', { name: 'Invoice 7' })
    expect(sheet).toHaveTextContent('<img src=x onerror=alert(1)>')
    expect(sheet.querySelector('img')).toBeNull()
    expect(sheet).toHaveTextContent('Bye')
  })
  it('says when a link is over', async () => {
    open(`#/paper/${token}`, () => json({ code: 'NOT_FOUND' }, 404))
    expect(await screen.findByRole('alert')).toHaveTextContent('This link is over or was closed')
  })
})
