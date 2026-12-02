import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { InquiryActions } from './InquiryActions'

const account = {
  email: 'applicant@example.com', phone: '09120000000', first_name: 'سارا',
  last_name: 'احمدی', date_joined: '2026-01-01T00:00:00Z',
  province_id: null, province_name: null, city_id: null, city_name: null,
}

function response(status: number, body: unknown) {
  return { ok: status < 400, status, json: async () => body }
}

function inquiryResult(targetType: string) {
  return {
    public_id: 'dc519713-b7b4-4cad-96b8-ec3dfb0a628a',
    target_type: targetType, status: 'new',
  }
}

function requests(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([url, init]) =>
    String(url).endsWith('/v1/inquiries/') && init?.method === 'POST',
  ) as [string, RequestInit][]
}

function authFetch(post: (body: Record<string, unknown>) => Promise<ReturnType<typeof response>> | ReturnType<typeof response>) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/v1/auth/me')) return response(200, account)
    if (url.endsWith('/v1/inquiries/') && init?.method === 'POST')
      return post(JSON.parse(String(init.body)) as Record<string, unknown>)
    throw new Error(`Unexpected request: ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function openDialog() {
  await userEvent.click(await screen.findByRole('button', { name: /درخواست همکاری/ }))
  return screen.getByRole('dialog', { name: 'ارسال درخواست همکاری' })
}

async function fillRequest(dialog: HTMLElement, subject: string, message: string) {
  fireEvent.change(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ }), { target: { value: subject } })
  fireEvent.change(within(dialog).getByRole('textbox', { name: /توضیحات درخواست/ }), { target: { value: message } })
}

beforeEach(() => {
  vi.stubEnv('VITE_USE_MOCK', 'false')
  document.cookie = 'csrftoken=inquiry-test; path=/'
  sessionStorage.clear()
})

describe('shared collaboration request dialog', () => {
  it.each([
    { targetType: 'product' as const, slug: 'pistachio', title: 'پسته صادراتی', owner: 'بازرگانی آفتاب', route: '/products/pistachio' },
    { targetType: 'transport_company' as const, slug: 'alpha-freight', title: 'باربری آلفا', owner: 'باربری آلفا', route: '/transportation/companies/alpha-freight' },
  ])('submits the correct $targetType target through the unified inquiry API', async ({ targetType, slug, title, owner, route }) => {
    const fetchMock = authFetch(() => response(201, inquiryResult(targetType)))
    renderWithProviders(
      <InquiryActions targetType={targetType} slug={slug} title={title} ownerName={owner} />,
      { route },
    )
    const dialog = await openDialog()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAttribute('dir', 'rtl')
    expect(within(dialog).getByText(title)).toBeInTheDocument()
    expect(within(dialog).getAllByText(new RegExp(owner)).length).toBeGreaterThan(0)
    const messagePlaceholder = within(dialog).getByRole('textbox', { name: /توضیحات درخواست/ }).getAttribute('placeholder') ?? ''
    expect(messagePlaceholder).toMatch(targetType === 'product' ? /خرید|قیمت|تعداد/ : /بار|مبدأ|مقصد/)
    await fillRequest(dialog, 'درخواست همکاری تجاری', 'لطفاً شرایط همکاری و ظرفیت موجود را اعلام کنید.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByText('درخواست همکاری شما با موفقیت ثبت شد.')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'مشاهده درخواست‌های من' })).toHaveAttribute('href', '/account/inquiries?tab=submitted')
    expect(within(dialog).getByRole('button', { name: 'بازگشت به صفحه' })).toBeInTheDocument()
    expect(requests(fetchMock)).toHaveLength(1)
    const [url, init] = requests(fetchMock)[0]
    expect(url).toBe('/api/v1/inquiries/')
    expect(init.headers).toEqual(expect.objectContaining({ 'X-CSRFToken': 'inquiry-test' }))
    expect(JSON.parse(String(init.body))).toEqual(expect.objectContaining({
      target_type: targetType, target_slug: slug,
      category: 'partnership', subject: 'درخواست همکاری تجاری',
      message: 'لطفاً شرایط همکاری و ظرفیت موجود را اعلام کنید.',
      client_key: expect.any(String),
    }))
  })

  it('keeps the recipient summary usable when its optional image fails', async () => {
    authFetch(() => response(201, inquiryResult('transport_company')))
    renderWithProviders(<InquiryActions targetType="transport_company" slug="alpha-freight" title="باربری آلفا" ownerName="باربری آلفا" targetImage="/missing-logo.png" />)
    const dialog = await openDialog()
    const image = dialog.querySelector('.iq-dialog-recipient-mark img')
    expect(image).toBeInTheDocument()
    fireEvent.error(image!)
    expect(dialog.querySelector('.iq-dialog-recipient-mark img')).not.toBeInTheDocument()
    expect(within(dialog).getByText('باربری آلفا')).toBeInTheDocument()
  })

  it('validates inline, focuses the first invalid field, and preserves long Persian input', async () => {
    const fetchMock = authFetch(() => response(201, inquiryResult('product')))
    renderWithProviders(<InquiryActions targetType="product" slug="pistachio" title="پسته صادراتی" ownerName="بازرگانی آفتاب" />)
    const dialog = await openDialog()
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    const subject = within(dialog).getByRole('textbox', { name: /موضوع درخواست/ })
    const message = within(dialog).getByRole('textbox', { name: /توضیحات درخواست/ })
    expect(subject).toHaveFocus()
    expect(subject).toHaveAttribute('aria-invalid', 'true')
    expect(message).toHaveAttribute('aria-invalid', 'true')
    expect(requests(fetchMock)).toHaveLength(0)
    const longMessage = 'برای همکاری در خرید و قیمت‌گذاری این محصول نیاز به جزئیات بیشتری داریم. '.repeat(9)
    await fillRequest(dialog, 'استعلام قیمت عمده', longMessage)
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByText('درخواست همکاری شما با موفقیت ثبت شد.')).toBeInTheDocument()
    expect(JSON.parse(String(requests(fetchMock)[0][1].body)).message).toBe(longMessage.trim())
  })

  it('keeps entered values after an API validation error and permits retry', async () => {
    let attempt = 0
    const fetchMock = authFetch(() => {
      attempt += 1
      return attempt === 1
        ? response(422, { error: { message: 'اطلاعات درخواست معتبر نیست.', details: { subject: ['موضوع نامعتبر است.'] } } })
        : response(201, inquiryResult('transport_company'))
    })
    renderWithProviders(<InquiryActions targetType="transport_company" slug="alpha-freight" title="باربری آلفا" ownerName="باربری آلفا" />)
    const dialog = await openDialog()
    await fillRequest(dialog, 'حمل بار صنعتی', 'بار صنعتی از تهران به اصفهان نیاز به حمل دارد.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByText(/اطلاعات درخواست معتبر نیست/)).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ })).toHaveAttribute('aria-invalid', 'true')
    expect(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ })).toHaveValue('حمل بار صنعتی')
    expect(within(dialog).getByRole('textbox', { name: /توضیحات درخواست/ })).toHaveValue('بار صنعتی از تهران به اصفهان نیاز به حمل دارد.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByText('درخواست همکاری شما با موفقیت ثبت شد.')).toBeInTheDocument()
    expect(requests(fetchMock)).toHaveLength(2)
    const keys = requests(fetchMock).map(([, init]) => JSON.parse(String(init.body)).client_key)
    expect(keys[1]).toBe(keys[0])
  })

  it('does not show success on a network failure and allows a retry', async () => {
    let attempt = 0
    const fetchMock = authFetch(() => {
      attempt += 1
      if (attempt === 1) throw new TypeError('Failed to fetch')
      return response(201, inquiryResult('product'))
    })
    renderWithProviders(<InquiryActions targetType="product" slug="pistachio" title="پسته صادراتی" ownerName="بازرگانی آفتاب" />)
    const dialog = await openDialog()
    await fillRequest(dialog, 'استعلام قیمت پسته', 'لطفاً قیمت و مقدار قابل عرضه را اعلام کنید.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(within(dialog).queryByText('درخواست همکاری شما با موفقیت ثبت شد.')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ })).toHaveValue('استعلام قیمت پسته')
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByText('درخواست همکاری شما با موفقیت ثبت شد.')).toBeInTheDocument()
    expect(requests(fetchMock)).toHaveLength(2)
  })

  it('keeps the submit control busy until persistence and sends one request for repeated clicks', async () => {
    let finish!: (value: ReturnType<typeof response>) => void
    const pending = new Promise<ReturnType<typeof response>>((resolve) => { finish = resolve })
    const fetchMock = authFetch(() => pending)
    renderWithProviders(<InquiryActions targetType="product" slug="pistachio" title="پسته صادراتی" ownerName="بازرگانی آفتاب" />)
    const dialog = await openDialog()
    await fillRequest(dialog, 'استعلام قیمت عمده', 'لطفاً قیمت خرید عمده و شرایط پرداخت را اعلام کنید.')
    const submit = within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' })
    await userEvent.click(submit)
    expect(submit).toBeDisabled()
    expect(within(dialog).queryByText('درخواست همکاری شما با موفقیت ثبت شد.')).not.toBeInTheDocument()
    await userEvent.click(submit)
    expect(requests(fetchMock)).toHaveLength(1)
    finish(response(201, inquiryResult('product')))
    expect(await within(dialog).findByText('درخواست همکاری شما با موفقیت ثبت شد.')).toBeInTheDocument()
    expect(requests(fetchMock)).toHaveLength(1)
  })

  it('keeps the confirmed success visible when a restored draft is submitted', async () => {
    const key = 'karfansa-inquiry-draft:product:pistachio'
    sessionStorage.setItem(key, JSON.stringify({
      category: 'partnership', subject: 'خرید پسته صادراتی',
      message: 'لطفاً قیمت عمده و شرایط همکاری را اعلام کنید.',
    }))
    authFetch(() => response(201, inquiryResult('product')))
    renderWithProviders(<InquiryActions targetType="product" slug="pistachio" title="پسته صادراتی" ownerName="بازرگانی آفتاب" />)
    const dialog = await screen.findByRole('dialog', { name: 'ارسال درخواست همکاری' })
    expect(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ })).toHaveValue('خرید پسته صادراتی')
    await userEvent.click(within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' }))
    expect(await within(dialog).findByText('درخواست همکاری شما با موفقیت ثبت شد.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(sessionStorage.getItem(key)).toBeNull()
  })

  it('asks before dismissing a changed form and restores the draft on reopen', async () => {
    authFetch(() => response(201, inquiryResult('product')))
    renderWithProviders(<InquiryActions targetType="product" slug="pistachio" title="پسته صادراتی" ownerName="بازرگانی آفتاب" />)
    const dialog = await openDialog()
    fireEvent.change(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ }), { target: { value: 'قیمت عمده پسته' } })
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'ادامه ویرایش' }))
    expect(within(dialog).getByRole('textbox', { name: /موضوع درخواست/ })).toHaveValue('قیمت عمده پسته')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(dialog).getByRole('button', { name: 'بستن و نگه‌داشتن پیش‌نویس' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const trigger = screen.getByRole('button', { name: /درخواست همکاری/ })
    expect(trigger).toHaveFocus()
    await userEvent.click(trigger)
    expect(within(screen.getByRole('dialog')).getByRole('textbox', { name: /موضوع درخواست/ })).toHaveValue('قیمت عمده پسته')
  })

  it('traps keyboard focus inside the dialog', async () => {
    authFetch(() => response(201, inquiryResult('product')))
    renderWithProviders(<InquiryActions targetType="product" slug="pistachio" title="پسته صادراتی" ownerName="بازرگانی آفتاب" />)
    const dialog = await openDialog()
    const first = within(dialog).getByRole('button', { name: 'بستن فرم' })
    const last = within(dialog).getByRole('button', { name: 'ارسال درخواست همکاری' })
    last.focus()
    await userEvent.tab()
    expect(first).toHaveFocus()
    await userEvent.tab({ shift: true })
    expect(last).toHaveFocus()
  })

  it('passes the original destination into the existing login flow', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/v1/auth/me')) return response(401, { error: { message: 'ورود لازم است.' } })
      throw new Error(`Unexpected request: ${String(input)}`)
    }))
    function LoginProbe() {
      const location = useLocation()
      return <output data-testid="return-to">{String(location.state?.returnTo ?? '')}</output>
    }
    renderWithProviders(
      <Routes>
        <Route path="/transportation/companies/:slug" element={<InquiryActions targetType="transport_company" slug="alpha-freight" title="باربری آلفا" ownerName="باربری آلفا" />} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>,
      { route: '/transportation/companies/alpha-freight?source=directory' },
    )
    await userEvent.click(await screen.findByRole('button', { name: /درخواست همکاری/ }))
    expect(await screen.findByTestId('return-to')).toHaveTextContent('/transportation/companies/alpha-freight?source=directory')
  })
})
