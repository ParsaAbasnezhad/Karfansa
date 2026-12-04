import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLocation, useNavigate } from 'react-router-dom'
import { renderWithProviders } from '@/test/render'
import { TransportRegistrationWizard } from './TransportRegistrationWizard'

const user = {
  email: 'owner@example.com',
  phone: '09120000000',
  first_name: 'مینا',
  last_name: 'احمدی',
  date_joined: '2026-01-01',
  province_id: null,
  province_name: null,
  city_id: null,
  city_name: null,
}

function installFetch(identities: unknown = { identities: [], active: null }) {
  const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input)
    let data: unknown
    if (url.endsWith('/v1/auth/me')) data = user
    else if (url.endsWith('/v1/business/identities')) data = identities
    else if (url.includes('/v1/geography/countries/'))
      data = [{ id: 1, iso2: 'IR', name_fa: 'ایران' }]
    else if (url.includes('/v1/geography/provinces/')) data = [{ id: 11, name_fa: 'تهران' }]
    else if (url.endsWith('/v1/transport-companies/transport-types/'))
      data = [{ code: 'road', name_fa: 'جاده‌ای' }]
    else if (url.endsWith('/v1/transport-companies/vehicle-types/'))
      data = [{ slug: 'truck', name_fa: 'کامیون', mode_code: 'road' }]
    else throw new Error(`Unexpected request: ${url}`)
    return { ok: true, status: 200, json: async () => data }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('transport registration wizard', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    localStorage.removeItem('karfansa-transport-registration-draft')
  })
  afterEach(() => vi.restoreAllMocks())

  it('removes an old browser draft and never stores legal identity fields locally', async () => {
    const legacyKey = 'karfansa-transport-registration-draft'
    localStorage.setItem(legacyKey, JSON.stringify({ representative_identity_number: '0123456789' }))
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem')
    installFetch()
    renderWithProviders(<TransportRegistrationWizard />, {
      route: '/business/transportation/register?step=1',
    })
    expect(await screen.findByRole('heading', { name: 'اطلاعات حقوقی' })).toBeVisible()
    expect(localStorage.getItem(legacyKey)).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: /شناسه ملی شرکت/ }), '12345678901')
    expect(storageWrite.mock.calls.some(([key]) => key === legacyKey)).toBe(false)
  })

  it('restores an existing transportation draft from the authenticated profile API', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      let data: unknown
      if (url.endsWith('/v1/auth/me')) data = user
      else if (url.endsWith('/v1/business/identities')) data = {
        identities: [{ kind: 'organization', id: 'org-1', role: 'owner', label: 'باربری سرور', verification_status: 'draft', is_active_context: true }],
        active: { kind: 'organization', id: 'org-1', role: 'owner', label: 'باربری سرور', verification_status: 'draft', is_active_context: true },
      }
      else if (url.endsWith('/v1/transport-companies/my-profile/')) data = {
        id: 'transport-1', status: 'draft', name: 'باربری ذخیره‌شده',
        national_id: '12345678901', representative_identity_number: '0123456789',
      }
      else if (url.endsWith('/v1/transport-companies/my-profile/completion/')) data = { percentage: 25, missing: ['address'], can_submit: false }
      else if (url.endsWith('/v1/transport-companies/my-profile/documents/')) data = []
      else if (url.includes('/v1/geography/countries/')) data = [{ id: 1, iso2: 'IR', name_fa: 'ایران' }]
      else if (url.includes('/v1/geography/provinces/')) data = [{ id: 11, name_fa: 'تهران' }]
      else if (url.endsWith('/v1/transport-companies/transport-types/')) data = [{ code: 'road', name_fa: 'جاده‌ای' }]
      else if (url.endsWith('/v1/transport-companies/vehicle-types/')) data = [{ slug: 'truck', name_fa: 'کامیون', mode_code: 'road' }]
      else throw new Error(`Unexpected request: ${url}`)
      return { ok: true, status: 200, json: async () => data }
    }))
    renderWithProviders(<TransportRegistrationWizard />, {
      route: '/business/transportation/register?step=1',
    })
    await waitFor(() => expect(screen.getByRole('textbox', { name: /نام فارسی شرکت/ })).toHaveValue('باربری ذخیره‌شده'))
    expect(screen.getByRole('textbox', { name: /شناسه ملی شرکت/ })).toHaveValue('12345678901')
    expect(localStorage.getItem('karfansa-transport-registration-draft')).toBeNull()
  })

  it('opens inside the business workspace and requires legal fields before continuing', async () => {
    const fetchMock = installFetch()
    renderWithProviders(<TransportRegistrationWizard />, {
      route: '/business/transportation/register',
    })
    expect(await screen.findByRole('heading', { name: 'ثبت و مدیریت شرکت حمل‌ونقل' })).toBeVisible()
    expect(screen.getByRole('complementary', { name: 'پیشرفت ثبت‌نام' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /ادامه/ }))
    expect(screen.getByRole('heading', { name: 'اطلاعات حقوقی' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /ادامه/ }))
    expect(screen.getByText('بخش‌های ضروری این مرحله را تکمیل کنید.')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'اطلاعات حقوقی' })).toBeVisible()
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          String(url).includes('/business/organizations') &&
          (init as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('changes coverage fields with the selected scope and keeps submission disabled for an incomplete draft', async () => {
    installFetch()
    renderWithProviders(<TransportRegistrationWizard />, {
      route: '/business/transportation/register?step=4',
    })
    expect(await screen.findByRole('heading', { name: 'خدمات و ناوگان' })).toBeVisible()
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /محدوده فعالیت/ }),
      'domestic',
    )
    expect(screen.getByText('استان‌های تحت پوشش')).toBeVisible()
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: /محدوده فعالیت/ }),
      'international',
    )
    expect(screen.getByText('کشورهای مبدأ')).toBeVisible()
    expect(screen.getByText('کشورهای مقصد')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /بررسی و ارسال/ }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /ارسال برای بررسی/ })).toBeDisabled(),
    )
  })

  it('starts a new registration when the active company is suspended', async () => {
    const suspended = {
      kind: 'organization', id: 'suspended-org', role: 'owner', label: 'شرکت معلق',
      verification_status: 'suspended', is_active_context: true,
    }
    const fetchMock = installFetch({ identities: [suspended], active: suspended })
    renderWithProviders(<TransportRegistrationWizard />, {
      route: '/business/transportation/register?step=0',
    })
    expect(await screen.findByDisplayValue('new')).toBeChecked()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/my-profile/'))).toBe(false)
    expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/v1/business/identity') && (init as RequestInit | undefined)?.method === 'POST',
    )).toBe(false)
  }, 15000)

  it('creates a new transportation draft through the atomic registration API', async () => {
    document.cookie = 'csrftoken=transport-start-test; path=/'
    const draft = {
      id: 'transport-1', organization_id: 'org-1', name: 'شرکت آزمایشی',
      status: 'draft', rejection_reason: '', establishment_year: null,
      completion: { percentage: 5, missing: ['national_id'], can_submit: false },
    }
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      let data: unknown = []
      if (url.endsWith('/v1/auth/me')) data = user
      else if (url.endsWith('/v1/business/identities')) data = { identities: [], active: null }
      else if (url.endsWith('/v1/transport-companies/registration/')) data = draft
      else if (url.endsWith('/v1/transport-companies/my-profile/')) data = draft
      else if (url.endsWith('/v1/transport-companies/my-profile/completion/')) data = draft.completion
      else if (url.endsWith('/v1/transport-companies/my-profile/documents/')) data = []
      else if (url.includes('/v1/geography/countries/')) data = [{ id: 1, iso2: 'IR', name_fa: 'ایران' }]
      else if (url.includes('/v1/geography/provinces/')) data = []
      else if (url.endsWith('/v1/transport-companies/transport-types/')) data = []
      else if (url.endsWith('/v1/transport-companies/vehicle-types/')) data = []
      else if (url.endsWith('/v1/business/identity') && init?.method === 'POST') data = { active: null }
      else throw new Error(`Unexpected request: ${url}`)
      return { ok: true, status: 200, json: async () => data }
    })
    vi.stubGlobal('fetch', fetchMock)
    renderWithProviders(<TransportRegistrationWizard />, {
      route: '/business/transportation/register?step=1',
    })
    await userEvent.type(await screen.findByRole('textbox', { name: /نام فارسی شرکت/ }), 'شرکت آزمایشی')
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/transport-companies/registration/',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'شرکت آزمایشی' }) }),
    ), { timeout: 10000 })
    expect(fetchMock.mock.calls.some(([url, init]) =>
      String(url).endsWith('/v1/business/organizations') && (init as RequestInit | undefined)?.method === 'POST',
    )).toBe(false)
  }, 20000)

  it('restores the visible step when browser history moves back', async () => {
    function HistoryControls() {
      const location = useLocation()
      const navigate = useNavigate()
      return <>
        <output data-testid="wizard-location">{location.search}</output>
        <button type="button" onClick={() => navigate(-1)}>History back</button>
      </>
    }
    installFetch()
    renderWithProviders(<><TransportRegistrationWizard /><HistoryControls /></>, {
      route: '/business/transportation/register?step=0',
    })
    expect(await screen.findByRole('heading', { name: 'نوع کسب‌وکار' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: /اطلاعات حقوقی/ }))
    expect(screen.getByTestId('wizard-location')).toHaveTextContent('step=1')
    expect(screen.getByRole('heading', { name: 'اطلاعات حقوقی' })).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'History back' }))
    expect(screen.getByTestId('wizard-location')).toHaveTextContent('step=0')
    expect(screen.getByRole('heading', { name: 'نوع کسب‌وکار' })).toBeVisible()
  }, 15000)
})
