import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

class FakeIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
})
import { renderWithProviders } from '@/test/render'
import { TransportationCompaniesPage } from './TransportationCompaniesPage'
import { TransportationCompanyDetailPage } from './TransportationCompanyDetailPage'

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const TRANSPORT_TYPES = [
  { code: 'road', name_fa: 'حمل‌ونقل جاده‌ای', name_en: 'Road', company_count: 3 },
  { code: 'sea', name_fa: 'حمل‌ونقل دریایی', name_en: 'Sea', company_count: 0 },
  { code: 'air', name_fa: 'حمل‌ونقل هوایی', name_en: 'Air', company_count: 0 },
  { code: 'rail', name_fa: 'حمل‌ونقل ریلی', name_en: 'Rail', company_count: 0 },
  { code: 'multimodal', name_fa: 'حمل‌ونقل ترکیبی', name_en: 'Multimodal', company_count: 0 },
  { code: 'warehouse', name_fa: 'انبارداری و لجستیک', name_en: 'Warehousing', company_count: 0 },
  { code: 'international', name_fa: 'حمل‌ونقل بین‌المللی', name_en: 'International', company_count: 0 },
  { code: 'customs', name_fa: 'ترخیص کالا و خدمات گمرکی', name_en: 'Customs', company_count: 0 },
  { code: 'urban', name_fa: 'حمل‌ونقل شهری و توزیع', name_en: 'Urban', company_count: 0 },
]

function companyCard(overrides: Record<string, unknown> = {}) {
  return {
    id: '1',
    slug: 'alpha-freight',
    name: 'باربری آلفا',
    english_name: 'Alpha Freight',
    logo: null,
    cover_image: null,
    description: 'حمل جاده‌ای داخلی',
    province: { name_fa: 'تهران' },
    city: { name_fa: 'تهران' },
    transport_types: [{ code: 'road', name_fa: 'حمل‌ونقل جاده‌ای', name_en: 'Road' }],
    tracking_available: true,
    insurance_available: false,
    customs_services: false,
    is_verified: true,
    fleet_capacity: '۲۰ کامیون',
    ...overrides,
  }
}

function stubListingApi(handler?: (url: string) => unknown | undefined) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    const custom = handler?.(url)
    if (custom !== undefined) return custom as ReturnType<typeof jsonResponse>
    if (url.includes('/v1/auth/me')) return jsonResponse({}, 401)
    if (url.includes('/v1/geography/provinces')) return jsonResponse([])
    if (url.includes('/v1/geography/cities')) return jsonResponse([])
    if (url.includes('/transport-types/')) return jsonResponse(TRANSPORT_TYPES)
    if (url.includes('/v1/transport-companies/')) {
      return jsonResponse({ items: [companyCard()], count: 1 })
    }
    return jsonResponse({}, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderListing(route = '/transportation/companies') {
  return renderWithProviders(
    <Routes>
      <Route path="/transportation/companies" element={<TransportationCompaniesPage />} />
    </Routes>,
    { route },
  )
}

describe('transportation listing redesign', () => {
  it('debounces search into server requests and paginates by offset', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = stubListingApi((url) => {
      if (url.includes('/v1/transport-companies/?')) {
        return jsonResponse({ items: [companyCard()], count: 25 })
      }
    })
    renderListing()
    const user = userEvent.setup()
    const input = screen.getByPlaceholderText('نام شرکت، خدمات یا موقعیت')
    await user.type(input, 'باربری')
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('search=%D8%A8%D8%A7%D8%B1%D8%A8%D8%B1%DB%8C'))).toBe(true)
    })
    await user.click(await screen.findByRole('button', { name: 'صفحه ۲' }))
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('offset=12'))).toBe(true)
    })
  }, 10000)

  it('renders the transportation hero artwork, RTL, category icons and preserves filtering', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = stubListingApi()
    const { container } = renderListing()

    // Transportation directory uses its dedicated artwork in the shared header.
    const hero = container.querySelector('.dir-hero')
    expect(hero).toBeInTheDocument()
    expect(hero?.querySelector('img')).toHaveAttribute('src', expect.stringContaining('transportation-banner'))
    expect(
      await screen.findByRole('heading', { name: 'شرکت‌های حمل‌ونقل کارفنسا' }),
    ).toBeInTheDocument()
    expect(container.querySelector('.tx-page')).toHaveAttribute('dir', 'rtl')

    // Category rail keeps listbox/option semantics + active state + icons + counts
    const listbox = await screen.findByRole('listbox', { name: 'دسته‌بندی حمل‌ونقل' })
    const road = await within(listbox).findByRole('option', { name: /حمل‌ونقل جاده‌ای/ })
    expect(road.querySelector('img')).toBeInTheDocument()
    expect(road).toHaveAttribute('aria-selected', 'false')

    await userEvent.click(road)
    await waitFor(() =>
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('transport_type=road'),
    )
    expect(
      within(screen.getByRole('listbox', { name: 'دسته‌بندی حمل‌ونقل' })).getByRole('option', {
        name: /حمل‌ونقل جاده‌ای/,
      }),
    ).toHaveAttribute('aria-selected', 'true')

    // Active filter chip appears and can clear the filter
    expect(screen.getByLabelText('فیلترهای فعال')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /پاک کردن همه/ }))
    await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)?.[0])).not.toContain('transport_type=road'))
  })

  it('renders structured enterprise cards with icon fallback and real verification only', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    stubListingApi()
    const { container } = renderListing()

    expect(await screen.findByRole('heading', { name: 'باربری آلفا' })).toBeInTheDocument()
    const card = container.querySelector('.tx-card')!
    // category + location + business info
    expect(within(card as HTMLElement).getByText('حمل‌ونقل جاده‌ای')).toBeInTheDocument()
    expect(within(card as HTMLElement).getByText(/تهران/)).toBeInTheDocument()
    expect(within(card as HTMLElement).getByText('ردیابی')).toBeInTheDocument()
    // real verification badge
    expect(within(card as HTMLElement).getByText('تأییدشده')).toBeInTheDocument()
    // no logo => icon-based fallback frame, not a broken image
    const mark = card.querySelector('.tx-mark')!
    expect(mark.className).toContain('is-fallback')
    expect(mark.querySelector('img')?.getAttribute('src')).toBeTruthy()
    // pinned footer CTA
    expect(within(card as HTMLElement).getByText('مشاهده پروفایل شرکت')).toBeInTheDocument()
    // result count
    expect(screen.getByText('۱ شرکت')).toBeInTheDocument()
  })

  it('shows professional skeleton loading, empty results and error retry', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')

    // loading: list request stays pending
    const pending = new Promise(() => {})
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/v1/geography/provinces')) return jsonResponse([])
        if (url.includes('/transport-types/')) return jsonResponse(TRANSPORT_TYPES)
        if (url.includes('/v1/transport-companies/')) return pending
        return jsonResponse({}, 401)
      }),
    )
    const { container, unmount } = renderListing()
    await waitFor(() => expect(container.querySelector('.tx-card-skeleton')).toBeInTheDocument())
    unmount()

    // empty
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/v1/geography/provinces')) return jsonResponse([])
        if (url.includes('/transport-types/')) return jsonResponse(TRANSPORT_TYPES)
        if (url.includes('/v1/transport-companies/')) return jsonResponse({ items: [], count: 0 })
        return jsonResponse({}, 401)
      }),
    )
    const emptyRender = renderListing()
    expect(await screen.findByText('هنوز شرکت حمل‌ونقلی در فهرست عمومی نیست')).toBeInTheDocument()
    emptyRender.unmount()

    // error + retry
    const failing = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/v1/geography/provinces')) return jsonResponse([])
      if (url.includes('/transport-types/')) return jsonResponse(TRANSPORT_TYPES)
      if (url.includes('/v1/transport-companies/')) return jsonResponse({ error: { message: 'خطا' } }, 500)
      return jsonResponse({}, 401)
    })
    vi.stubGlobal('fetch', failing)
    renderListing()
    expect(
      await screen.findByText('فهرست شرکت‌های حمل‌ونقل در دسترس نیست'),
    ).toBeInTheDocument()
    const callsBefore = failing.mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'تلاش دوباره' }))
    await waitFor(() => expect(failing.mock.calls.length).toBeGreaterThan(callsBefore))
  })
})

describe('transportation detail redesign', () => {
  function stubDetailApi(detail: Record<string, unknown>) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/v1/auth/me')) return jsonResponse({}, 401)
        if (url.includes('/v1/transport-companies/')) return jsonResponse(detail)
        return jsonResponse({}, 404)
      }),
    )
  }

  function renderDetail() {
    return renderWithProviders(
      <Routes>
        <Route path="/transportation/companies/:slug" element={<TransportationCompanyDetailPage />} />
      </Routes>,
      { route: '/transportation/companies/alpha-freight' },
    )
  }

  it('renders breadcrumb, profile header, two-column layout, sticky sidebar and real contact', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    stubDetailApi({
      ...companyCard(),
      vehicle_types: [{ slug: 'truck', name_fa: 'کامیون', name_en: 'Truck' }],
      service_provinces: [{ slug: 'tehran', name_fa: 'تهران' }],
      origin_countries: [],
      destination_countries: [],
      address: 'تهران',
      phone: '+982112345678',
      mobile: '',
      email: 'contact@example.com',
      website: 'https://example.com',
      whatsapp: '',
      telegram: '@alpha_freight',
      instagram: '',
    })
    const { container } = renderDetail()

    expect(await screen.findByRole('heading', { name: 'باربری آلفا' })).toBeInTheDocument()
    // breadcrumb navigation
    expect(screen.getByRole('navigation', { name: 'مسیر صفحه' })).toBeInTheDocument()
    // profile header + transportation category + real verification
    expect(screen.getAllByText('حمل‌ونقل جاده‌ای').length).toBeGreaterThan(0)
    expect(screen.getAllByText('تأییدشده').length).toBeGreaterThan(0)
    // icon fallback (no logo)
    expect(container.querySelector('.tx-mark.is-fallback')).toBeInTheDocument()
    // structured two-column layout with sticky sidebar
    expect(container.querySelector('.kd-layout')).toBeInTheDocument()
    expect(container.querySelector('.kd-main')).toBeInTheDocument()
    const sidebar = container.querySelector('.kd-sidebar')!
    expect(sidebar).toBeInTheDocument()
    expect(sidebar.querySelector('#contact')).toBeInTheDocument()
    // contact preserved
    expect(within(sidebar as HTMLElement).getByRole('link', { name: /تلفن شرکت/ })).toHaveAttribute(
      'href',
      'tel:+982112345678',
    )
    expect(within(sidebar as HTMLElement).getByRole('link', { name: /ایمیل/ })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:contact@example.com'),
    )
    expect(within(sidebar as HTMLElement).getByRole('link', { name: /تلگرام/ })).toHaveAttribute(
      'href',
      'https://t.me/alpha_freight',
    )
    // sections
    expect(screen.getByRole('heading', { name: 'معرفی شرکت' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'خدمات حمل‌ونقل' })).toBeInTheDocument()
    // operational info, fleet, coverage
    expect(screen.getByText('۲۰ کامیون')).toBeInTheDocument()
    expect(screen.getByText('استان‌های تحت پوشش')).toBeInTheDocument()
    // mobile accessible contact action
    expect(container.querySelector('.tx-mobile-cta')).toBeInTheDocument()
    // no fabricated statistics / ratings
    expect(screen.queryByText(/امتیاز|نظرات|رضایت/)).not.toBeInTheDocument()
  })

  it('hides verification when not supported by backend data and omits empty contact', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    stubDetailApi({
      ...companyCard({ is_verified: false }),
      vehicle_types: [],
      service_provinces: [],
      origin_countries: [],
      destination_countries: [],
      address: '',
      phone: '',
      mobile: '',
      email: '',
      website: '',
      whatsapp: '',
      telegram: '',
      instagram: '',
    })
    renderDetail()
    expect(await screen.findByRole('heading', { name: 'باربری آلفا' })).toBeInTheDocument()
    expect(screen.queryByText('تأییدشده')).not.toBeInTheDocument()
    expect(screen.getByText('راه ارتباطی مستقیمی برای این شرکت ثبت نشده است.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'ناوگان و تجهیزات حمل‌ونقل' })).not.toBeInTheDocument()
  })

  it('renders only returned gallery images on the public detail page', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    stubDetailApi({
      ...companyCard(),
      vehicle_types: [],
      service_provinces: [],
      origin_countries: [],
      destination_countries: [],
      address: '', phone: '', mobile: '', email: '', website: '', whatsapp: '', telegram: '', instagram: '',
      gallery_images: [{ id: 'image-1', image: '/api/v1/transport-companies/alpha-freight/gallery/image-1/file/', alt_text: 'کامیون شرکت', sort_order: 0 }],
    })
    renderDetail()
    const galleryTitle = await screen.findByRole('heading', { name: 'ناوگان و تجهیزات حمل‌ونقل' })
    const section = galleryTitle.closest('section') as HTMLElement
    expect(within(section).getByRole('img', { name: 'کامیون شرکت' })).toHaveAttribute('loading', 'lazy')
  })
})
