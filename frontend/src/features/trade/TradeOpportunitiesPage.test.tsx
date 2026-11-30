import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { TradeOpportunitiesPage } from './TradeOpportunitiesPage'

vi.mock('@/features/auth/useAuth', () => ({
  useAuth: () => ({ data: null, isPending: false, error: null, isError: false }),
}))

const opportunity = {
  id: 17,
  slug: 'date-export',
  title: 'فرصت صادرات خرما',
  province_slug: 'kerman',
  province_name_fa: 'کرمان',
  city_name_fa: 'بم',
  product_slug: 'dates',
  product_name_fa: 'خرما',
  service_listing_slug: null,
  industry_slug: null,
  industry_name_fa: null,
  opportunity_type: 'export',
  opportunity_type_display: 'صادرات',
  description: 'شرح فرصت صادرات خرما',
  target_market: 'امارات',
  required_volume: null,
  volume_unit: '',
  min_value: null,
  max_value: null,
  currency: '',
  company: null,
  source: 'کارفنسا',
  source_url: '',
  published_at: '2026-10-01T00:00:00Z',
  valid_until: null,
  review_status: 'approved',
  review_status_display: 'تأییدشده',
  is_published: true,
  relevance_score: 90,
  last_reviewed_at: null,
  created_at: '2026-10-01T00:00:00Z',
  match_score: 90,
  has_verified_contact: false,
}

function stubTradeApi() {
  vi.stubEnv('VITE_USE_MOCK', 'false')
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      const body = url.includes('/trade/options/')
        ? {
            provinces: [],
            products: [],
            industries: [],
            companies: [],
            opportunity_types: [],
          }
        : {
            results: [opportunity],
            count: 1,
            page: 1,
            page_size: 20,
            total_pages: 1,
            applied_filters: {},
            interpreted: {
              product: '',
              province: '',
              city: '',
              category: '',
              opportunity_type: '',
              quantity: null,
              quantity_unit: '',
            },
          }
      return Promise.resolve({ ok: true, json: async () => body })
    }),
  )
}

describe('TradeOpportunitiesPage', () => {
  it('links each opportunity card to its slug detail page', async () => {
    stubTradeApi()
    renderWithProviders(<TradeOpportunitiesPage />, { route: '/trade/' })

    expect(await screen.findByRole('link', { name: 'مشاهده جزئیات فرصت' })).toHaveAttribute(
      'href',
      '/trade/date-export/',
    )
  })

  it('opens and closes the mobile filters from their controls', async () => {
    stubTradeApi()
    renderWithProviders(<TradeOpportunitiesPage />, { route: '/trade/' })

    const filterPanel = await screen.findByRole('region', { name: 'فیلتر و جستجوی فرصت‌ها' })
    const toggle = screen.getByRole('button', { name: 'فیلترها' })
    expect(filterPanel).not.toHaveClass('is-open')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(toggle)
    expect(filterPanel).toHaveClass('is-open')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'بستن فیلترها' }))
    expect(filterPanel).not.toHaveClass('is-open')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })
})
