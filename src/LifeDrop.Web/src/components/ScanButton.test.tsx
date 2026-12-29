import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ScanButton } from './ScanButton.tsx'

const stream = { getTracks: () => [{ stop: () => {} }] }

describe('reads a barcode with the camera (step 5.176)', () => {
  beforeAll(() => {
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })   // jsdom never loads real video data
  })
  afterEach(() => {
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
  })

  it('shows no button in a browser that cannot scan', () => {
    const { container } = render(<ScanButton onCode={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('opens the camera, reads the first code found and closes', async () => {
    const user = userEvent.setup()
    const detect = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ rawValue: '8690123456789' }])
    ;(window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class { detect = detect }
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn().mockResolvedValue(stream) }, configurable: true })
    const onCode = vi.fn()
    render(<ScanButton onCode={onCode} />)
    await user.click(await screen.findByRole('button', { name: 'Scan a barcode' }))
    await screen.findByText('Hold the barcode in front of the camera.')
    await waitFor(() => expect(onCode).toHaveBeenCalledWith('8690123456789'))
    expect(screen.queryByText('Hold the barcode in front of the camera.')).not.toBeInTheDocument()
  })

  it('says the camera could not be opened when the browser refuses it', async () => {
    const user = userEvent.setup()
    ;(window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class { detect = vi.fn() }
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true })
    render(<ScanButton onCode={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Scan a barcode' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The camera could not be opened.')
  })
})
