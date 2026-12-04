import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { IndividualRegistrationWizard } from './IndividualRegistrationWizard'

const user = {
  email: 'individual@example.com',
  phone: '09120004441',
  first_name: 'مینا',
  last_name: 'آزمون',
  date_joined: '2026-01-01',
  province_id: null,
  province_name: null,
  city_id: null,
  city_name: null,
}

function response(body: unknown, status = 200) {
  return { ok: status < 400, status, json: async () => body }
}

function installFetch(profile: unknown = null) {
  const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/v1/auth/me')) return response(user)
    if (url.endsWith('/v1/business/individual')) {
      return profile
        ? response(profile)
        : response({ error: { message: 'پروفایل فردی پیدا نشد.' } }, 404)
    }
    if (url.includes('/v1/geography/countries/'))
      return response([{ id: 1, iso2: 'IR', name_fa: 'ایران' }])
    if (url.includes('/v1/geography/provinces/'))
      return response([{ id: 11, name_fa: 'تهران' }])
    if (url.includes('/v1/geography/cities/'))
      return response([{ id: 21, name_fa: 'تهران', province_id: 11 }])
    if (url.includes('/v1/geography/industry-profiles/'))
      return response({ items: [{ id: 31, name_fa: 'کشاورزی' }] })
    if (url.endsWith('/v1/business/documents')) return response([])
    if (url.endsWith('/v1/business/individual/completion'))
      return response({ percentage: 0, missing: ['document_identity'], can_submit: false })
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('IndividualRegistrationWizard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('prevents URL step skipping and does not create an incomplete identity', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = installFetch()
    renderWithProviders(<IndividualRegistrationWizard />, {
      route: '/business/individual/register?step=5',
    })
    expect(await screen.findByRole('heading', { name: 'اطلاعات هویتی' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره و ادامه' }))
    expect(
      screen.getByText('کد ملی یا شماره مدرک هویتی ضروری است.'),
    ).toBeVisible()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/v1/business/individual') &&
          (init as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('restores a saved profile from the authenticated API without browser storage', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    document.cookie = 'csrftoken=individual-draft-test; path=/'
    const fetchMock = installFetch({
      id: 4,
      display_name: 'کارگاه ذخیره‌شده',
      first_name: 'مینا',
      last_name: 'آزمون',
      national_id: '0012345679',
      professional_title: 'تولیدکننده',
      bio: 'معرفی ذخیره‌شده',
      industry_id: 31,
      industry_name: 'کشاورزی',
      products_services: 'محصولات کشاورزی',
      activity_license_number: '',
      country_id: 1,
      province_id: 11,
      city_id: 21,
      province_name: 'تهران',
      city_name: 'تهران',
      public_phone: '09120004441',
      public_email: '',
      activity_address: 'تهران، نشانی نمونه',
      postal_code: '1234567890',
      is_public: false,
      verification_status: 'rejected',
      rejection_reason: 'مدرک واضح نیست',
    })
    renderWithProviders(<IndividualRegistrationWizard />, {
      route: '/business/individual/register?step=1',
    })
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /نام نمایشی کسب‌وکار/ })).toHaveValue(
        'کارگاه ذخیره‌شده',
      ),
    )
    expect(screen.getByRole('textbox', { name: /کد ملی یا شماره مدرک هویتی/ })).toHaveValue(
      '0012345679',
    )
    expect(screen.getByText(/درخواست پیشین نیازمند اصلاح است/)).toHaveTextContent('مدرک واضح نیست')
    expect(localStorage.length).toBe(0)
    await userEvent.type(screen.getByRole('textbox', { name: /نام نمایشی کسب‌وکار/ }), ' نو')
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/v1/business/individual') &&
      (init as RequestInit | undefined)?.method === 'PATCH',
    )).toBe(true), { timeout: 10000 })
    expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/v1/business/individual') &&
      (init as RequestInit | undefined)?.method === 'POST',
    )).toBe(false)
  })
})
