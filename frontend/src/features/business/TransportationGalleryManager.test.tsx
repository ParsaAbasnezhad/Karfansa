import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import {
  TransportationGalleryManager,
  type ManagedFleetImage,
} from './TransportationGalleryManager'

const api = vi.hoisted(() => ({
  get: vi.fn(),
  sendForm: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
  remove: vi.fn(),
}))

vi.mock('@/lib/api-client', () => ({
  ApiError: class ApiError extends Error {},
  apiGet: api.get,
  apiSendFormWithProgress: api.sendForm,
  apiPatch: api.patch,
  apiPost: api.post,
  apiDelete: api.remove,
}))

const images = (count: number): ManagedFleetImage[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `image-${index + 1}`,
    image: `/private/image-${index + 1}`,
    alt_text: `ناوگان ${index + 1}`,
    sort_order: index,
    review_status: 'approved',
  }))

function file(name = 'fleet.png', type = 'image/png') {
  return new File(['valid-image-data'], name, { type })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 800, height: 600, close: vi.fn() })),
  )
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:fleet-preview'),
  })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  api.patch.mockResolvedValue({})
  api.post.mockResolvedValue({})
  api.remove.mockResolvedValue({})
  api.sendForm.mockResolvedValue({})
})

describe('TransportationGalleryManager', () => {
  it.each([0, 1, 2, 3])('renders %i images and the remaining upload slots', async (count) => {
    api.get.mockResolvedValue({ company_id: 'company-1', can_manage: true, images: images(count) })
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)

    expect(
      await screen.findByText(
        `${count === 0 ? '۰' : count === 1 ? '۱' : count === 2 ? '۲' : '۳'} از ۳ تصویر`,
      ),
    ).toBeVisible()
    expect(screen.queryAllByRole('button', { name: /افزودن تصویر/ })).toHaveLength(3 - count)
    expect(screen.queryAllByRole('img', { name: /ناوگان/ })).toHaveLength(count)
  })

  it('uploads a valid image with a local preview and progress', async () => {
    let galleryImages = images(0)
    api.get.mockImplementation(async () => ({
      company_id: 'company-1',
      can_manage: true,
      images: galleryImages,
    }))
    api.sendForm.mockImplementation(async (_path, _method, _form, onProgress) => {
      onProgress(100)
      galleryImages = images(1)
      return {}
    })
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    await screen.findByText('۰ از ۳ تصویر')

    await userEvent.click(screen.getAllByRole('button', { name: /افزودن تصویر/ })[0])
    await userEvent.upload(screen.getByLabelText('انتخاب تصویر ناوگان'), file())
    expect(await screen.findByRole('img', { name: 'پیش‌نمایش تصویر انتخاب‌شده' })).toHaveAttribute(
      'src',
      'blob:fleet-preview',
    )
    await userEvent.type(screen.getByLabelText('توضیح اختیاری تصویر'), 'ناوگان شرکت')
    await userEvent.click(screen.getByRole('button', { name: 'بارگذاری تصویر' }))

    await waitFor(() => expect(api.sendForm).toHaveBeenCalledOnce())
    const [path, method, form] = api.sendForm.mock.calls[0]
    expect(path).toBe('/v1/transport-companies/my-gallery/')
    expect(method).toBe('POST')
    expect(form.get('upload')).toBeInstanceOf(File)
    expect(form.get('alt_text')).toBe('ناوگان شرکت')
    expect(await screen.findByText('۱ از ۳ تصویر')).toBeVisible()
  })

  it('replaces an image and rejects unsupported files before upload', async () => {
    api.get.mockResolvedValue({ company_id: 'company-1', can_manage: true, images: images(1) })
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    await screen.findByText('۱ از ۳ تصویر')

    await userEvent.click(screen.getByRole('button', { name: 'جایگزینی' }))
    await userEvent.upload(
      screen.getByLabelText('انتخاب تصویر ناوگان'),
      file('bad.svg', 'image/svg+xml'),
      { applyAccept: false },
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('فقط فایل‌های JPEG، PNG و WebP')
    expect(api.sendForm).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'جایگزینی' }))
    await userEvent.upload(
      screen.getByLabelText('انتخاب تصویر ناوگان'),
      file('replacement.webp', 'image/webp'),
    )
    await userEvent.click(screen.getByRole('button', { name: 'بارگذاری تصویر' }))
    await waitFor(() => expect(api.sendForm).toHaveBeenCalledOnce())
    expect(api.sendForm.mock.calls[0][0]).toBe(
      '/v1/transport-companies/my-gallery/image-1/replace/',
    )
    expect(api.sendForm.mock.calls[0][1]).toBe('POST')
  })

  it('confirms deletion and updates ordering', async () => {
    api.get.mockResolvedValue({ company_id: 'company-1', can_manage: true, images: images(2) })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    await screen.findByText('۲ از ۳ تصویر')

    await userEvent.click(screen.getByRole('button', { name: 'انتقال تصویر 2 به ابتدا' }))
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/v1/transport-companies/my-gallery/reorder/', {
        image_ids: ['image-2', 'image-1'],
      }),
    )
    await userEvent.click(screen.getAllByRole('button', { name: 'حذف' })[0])
    await waitFor(() =>
      expect(api.remove).toHaveBeenCalledWith('/v1/transport-companies/my-gallery/image-1/'),
    )
    expect(confirm).toHaveBeenCalled()
    confirm.mockRestore()
  })

  it('saves an optional image description', async () => {
    api.get.mockResolvedValue({ company_id: 'company-1', can_manage: true, images: images(1) })
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    const input = await screen.findByRole('textbox', { name: 'توضیح تصویر' })
    await userEvent.clear(input)
    await userEvent.type(input, 'تریلی‌های شرکت')
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره توضیح' }))
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/v1/transport-companies/my-gallery/image-1/', {
        alt_text: 'تریلی‌های شرکت',
      }),
    )
  })

  it('rejects oversized and corrupted images before upload', async () => {
    api.get.mockResolvedValue({ company_id: 'company-1', can_manage: true, images: images(0) })
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    await screen.findByText('۰ از ۳ تصویر')
    const input = screen.getByLabelText('انتخاب تصویر ناوگان')
    await userEvent.upload(
      input,
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('حداکثر ۵ مگابایت')
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new Error('bad image')
      }),
    )
    await userEvent.upload(input, file('corrupt.png'))
    expect(await screen.findByRole('alert')).toHaveTextContent('خراب یا نامعتبر')
    expect(api.sendForm).not.toHaveBeenCalled()
  })

  it('accepts drag and drop and reports server errors', async () => {
    api.get.mockResolvedValue({ company_id: 'company-1', can_manage: true, images: images(0) })
    api.sendForm.mockRejectedValue(new Error('بارگذاری انجام نشد.'))
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    const slot = (await screen.findAllByRole('button', { name: /افزودن تصویر/ }))[0]
    fireEvent.drop(slot, { dataTransfer: { files: [file()] } })
    expect(await screen.findByRole('img', { name: 'پیش‌نمایش تصویر انتخاب‌شده' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'بارگذاری تصویر' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('بارگذاری انجام نشد.')
  })

  it('hides gallery management when the response does not match the active company', async () => {
    api.get.mockResolvedValue({ company_id: 'company-2', can_manage: false, images: [] })
    renderWithProviders(<TransportationGalleryManager companyId="company-1" />)
    await waitFor(() => expect(api.get).toHaveBeenCalled())
    expect(screen.queryByText('مدیریت تصاویر ناوگان و تجهیزات')).not.toBeInTheDocument()
  })
})
