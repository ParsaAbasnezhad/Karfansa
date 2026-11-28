import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { transportGalleryApi } from '@/api/transportGallery'
import { ToastProvider } from './ToastProvider'
import { TransportGalleryAdmin } from './TransportGalleryAdmin'

vi.mock('@/api/transportGallery', () => ({
  transportGalleryApi: {
    list: vi.fn(), upload: vi.fn(), replace: vi.fn(), describe: vi.fn(),
    moderate: vi.fn(), reorder: vi.fn(), remove: vi.fn(),
  },
}))

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><ToastProvider><TransportGalleryAdmin companyId="company-1" /></ToastProvider></QueryClientProvider>)
}

describe('Control Center transportation gallery', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows available slots and rejects unsupported files before upload', async () => {
    vi.mocked(transportGalleryApi.list).mockResolvedValue({
      items: [], permissions: { upload: true, replace: true, delete: true, approve: true, reject: true },
    })
    show()
    expect(await screen.findByText('هنوز تصویری ثبت نشده است')).toBeInTheDocument()
    expect(screen.getByText('۰ از ۳ تصویر'.replace('۰', '0'))).toBeInTheDocument()
    const picker = screen.getByText('افزودن تصویر ناوگان').closest('label')?.querySelector('input')
    expect(picker).toBeTruthy()
    fireEvent.change(picker!, { target: { files: [new File(['<svg/>'], 'unsafe.svg', { type: 'image/svg+xml' })] } })
    expect(screen.getByRole('alert')).toHaveTextContent('فقط تصویر JPEG، PNG یا WebP')
    expect(transportGalleryApi.upload).not.toHaveBeenCalled()
  })

  it('shows moderation state and confirms deletion', async () => {
    vi.mocked(transportGalleryApi.list).mockResolvedValue({
      items: [{ id: 'image-1', image_url: '/private/image-1', alt_text: 'کامیون شرکت', sort_order: 0, review_status: 'pending' }],
      permissions: { upload: true, replace: true, delete: true, approve: true, reject: true },
    })
    vi.mocked(transportGalleryApi.remove).mockResolvedValue({ deleted: true })
    show()
    expect(await screen.findByAltText('کامیون شرکت')).toBeInTheDocument()
    expect(screen.getByText('در انتظار بررسی')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'حذف تصویر' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'حذف تصویر' }))
    await waitFor(() => expect(transportGalleryApi.remove).toHaveBeenCalledWith('company-1', 'image-1'))
  })

  it('hides all mutation controls for a viewer', async () => {
    vi.mocked(transportGalleryApi.list).mockResolvedValue({
      items: [{ id: 'image-1', image_url: '/private/image-1', alt_text: '', sort_order: 0, review_status: 'approved' }],
      permissions: { upload: false, replace: false, delete: false, approve: false, reject: false },
    })
    show()
    expect(await screen.findByText('تأییدشده')).toBeInTheDocument()
    expect(screen.queryByText('افزودن تصویر ناوگان')).not.toBeInTheDocument()
    expect(screen.queryByText('جایگزینی')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'حذف تصویر' })).not.toBeInTheDocument()
    expect(screen.queryByText('تأیید انتشار')).not.toBeInTheDocument()
  })
})
