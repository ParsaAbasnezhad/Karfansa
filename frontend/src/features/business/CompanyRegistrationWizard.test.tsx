import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { CompanyRegistrationWizard } from './CompanyRegistrationWizard'

const user = {
  email: 'company-owner@example.com',
  phone: '09120004443',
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

function installFetch(companies: unknown[] = []) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/v1/auth/me')) return response(user)
    if (url.endsWith('/v1/business/organizations')) return response(companies)
    if (url.endsWith('/v1/business/organizations/company-1') && init?.method === 'PATCH')
      return response(companies[0])
    if (url.includes('/v1/geography/countries/'))
      return response([{ id: 1, iso2: 'IR', name_fa: 'ایران' }])
    if (url.includes('/v1/geography/provinces/'))
      return response([{ id: 11, name_fa: 'تهران' }])
    if (url.includes('/v1/geography/cities/'))
      return response([{ id: 21, name_fa: 'تهران', province_id: 11 }])
    if (url.includes('/v1/geography/industry-profiles/'))
      return response({ items: [{ id: 31, name_fa: 'کشاورزی', products: [] }] })
    if (url.includes('/v1/business/documents')) return response([])
    if (url.includes('/v1/business/organizations/company-1/completion'))
      return response({ percentage: 40, missing: ['document_registration'], can_submit: false })
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('CompanyRegistrationWizard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('prevents URL step skipping and does not create an incomplete company', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = installFetch()
    renderWithProviders(<CompanyRegistrationWizard />, {
      route: '/business/company/register?step=6',
    })
    expect(await screen.findByRole('heading', { name: 'اطلاعات حقوقی شرکت' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'ذخیره و ادامه' }))
    expect(screen.getByText('نوع حقوقی ضروری است.')).toBeVisible()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).endsWith('/v1/business/organizations') &&
          (init as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('restores a rejected company draft from the authenticated API', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    document.cookie = 'csrftoken=company-draft-test; path=/'
    const fetchMock = installFetch([
      {
        id: 'company-1',
        name: 'شرکت بازیابی‌شده',
        english_name: 'Restored Co',
        legal_entity_type: 'سهامی خاص',
        organization_type: 'trading',
        national_id: '12345678901',
        registration_number: '123456',
        establishment_year: 2020,
        description: 'معرفی شرکت بازیابی‌شده',
        representative_first_name: 'مینا',
        representative_last_name: 'آزمون',
        representative_identity_number: '0012345679',
        representative_phone: user.phone,
        representative_position: 'مدیرعامل',
        representative_relationship: 'owner',
        industry_id: 31,
        products_services: 'محصولات کشاورزی',
        activity_license_number: '',
        country_id: 1,
        province_id: 11,
        city_id: 21,
        address: 'نشانی بازیابی‌شده',
        postal_code: '1234567890',
        phone: '02112345678',
        mobile: '',
        email: 'office@example.com',
        website: '',
        verification_status: 'rejected',
        rejection_reason: 'مدرک ثبت نیازمند اصلاح است.',
        role: 'owner',
      },
    ])
    renderWithProviders(<CompanyRegistrationWizard />, {
      route: '/business/company/register?step=1',
    })
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /نام رسمی شرکت/ })).toHaveValue(
        'شرکت بازیابی‌شده',
      ),
    )
    expect(screen.getByText(/درخواست پیشین نیازمند اصلاح است/)).toHaveTextContent(
      'مدرک ثبت نیازمند اصلاح است.',
    )
    expect(localStorage.length).toBe(0)
    await userEvent.type(screen.getByRole('textbox', { name: /نام رسمی شرکت/ }), ' نو')
    await waitFor(() => expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/v1/business/organizations/company-1') &&
      (init as RequestInit | undefined)?.method === 'PATCH',
    )).toBe(true), { timeout: 10000 })
    expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/v1/business/organizations') &&
      (init as RequestInit | undefined)?.method === 'POST',
    )).toBe(false)
  })
})
