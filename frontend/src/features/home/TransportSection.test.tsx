import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { TransportSection } from './TransportSection'

function response(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

function company(index: number, verified = false) {
  return {
    id: String(index),
    slug: `company-${index}`,
    name: `شرکت ${index}`,
    logo: `/media/logos/${index}.png`,
    cover_image: `/media/covers/${index}.jpg`,
    description: 'ارائه خدمات حمل‌ونقل داخلی و بین‌المللی',
    province: { slug: 'tehran', name_fa: 'تهران' },
    city: { id: 1, name_fa: 'ری' },
    transport_types: [{ code: 'road', name_fa: 'حمل‌ونقل جاده‌ای' }],
    is_verified: verified,
    tracking_available: true,
    insurance_available: false,
    customs_services: false,
  }
}

describe('homepage transportation preview', () => {
  it('uses the public homepage API, caps cards at eight, and links to real detail routes', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      response({
        items: Array.from({ length: 9 }, (_, index) => company(index + 1, index === 0)),
        counts: { all: 9, road: 9 },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const user = userEvent.setup()
    const { container } = renderWithProviders(
      <Routes>
        <Route path="/" element={<TransportSection />} />
        <Route path="/transportation/companies/:slug" element={<p>جزئیات شرکت</p>} />
      </Routes>,
    )

    expect(await screen.findByRole('heading', { name: 'شرکت‌های حمل‌ونقل' })).toBeInTheDocument()
    await waitFor(() => expect(container.querySelectorAll('.tx-card')).toHaveLength(8))
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/v1/transport-companies/homepage/')
    const first = container.querySelector('.tx-card') as HTMLElement
    expect(within(first).getAllByText('حمل‌ونقل جاده‌ای').length).toBeGreaterThan(0)
    expect(within(first).getByText('تهران، ری')).toBeInTheDocument()
    expect(within(first).getByText('رهگیری محموله')).toBeInTheDocument()
    expect(within(first).getByText('تأییدشده')).toBeInTheDocument()
    expect(container.querySelectorAll('.tx-card .dir-badge')).toHaveLength(1)
    expect(first.querySelector('.tx-card-cover')).toHaveAttribute('src', '/media/covers/1.jpg')
    expect(first.querySelector('.tx-card-logo-overlay img')).toHaveAttribute(
      'src',
      '/media/logos/1.png',
    )
    expect(screen.getByRole('link', { name: 'مشاهده همه شرکت‌های حمل‌ونقل' })).toHaveAttribute(
      'href',
      '/transportation/companies',
    )
    expect(first).toHaveAttribute('href', '/transportation/companies/company-1')
    await user.click(first)
    expect(screen.getByText('جزئیات شرکت')).toBeInTheDocument()
  })

  it('keeps category tabs backed by eligible company results', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      return response({
        items: url.includes('transport_type=sea')
          ? [{ ...company(2), transport_types: [{ code: 'sea', name_fa: 'حمل‌ونقل دریایی' }] }]
          : [company(1)],
        counts: { all: 2, road: 1, sea: 1 },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<TransportSection />)
    const tabs = await screen.findByRole('tablist', { name: 'نوع شرکت' })
    await userEvent.click(within(tabs).getByRole('tab', { name: /دریایی/ }))
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('transport_type=sea'))).toBe(
        true,
      ),
    )
    expect(await screen.findByRole('heading', { name: 'شرکت 2' })).toBeInTheDocument()
  })

  it('shows a useful empty state and a retry action on API errors', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ items: [], counts: {} })),
    )
    const empty = renderWithProviders(<TransportSection />)
    expect(
      await screen.findByText('در حال حاضر شرکتی برای نمایش در این دسته ثبت نشده است.'),
    ).toBeInTheDocument()
    empty.unmount()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ error: { message: 'Unavailable' } }, 503)),
    )
    renderWithProviders(<TransportSection />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'تلاش دوباره' })).toBeInTheDocument()
  })
})
