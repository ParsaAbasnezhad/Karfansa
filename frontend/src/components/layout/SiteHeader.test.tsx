import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { SiteHeader } from './SiteHeader'
import { SiteFooter } from './SiteFooter'

describe('SiteHeader authentication actions', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps login and registration available when signed out', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')
    renderWithProviders(<SiteHeader />)

    expect(await screen.findAllByText('ورود / ثبت‌نام')).toHaveLength(2)
    expect(screen.getByText('ثبت‌نام')).toBeInTheDocument()
  })

  it('offers the install action in the header and mobile drawer', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')
    const { container } = renderWithProviders(<SiteHeader />)

    expect(container.querySelector('.pwa-header-install')).toHaveTextContent('راهنمای نصب')
    await userEvent.click(screen.getByRole('button', { name: 'منو' }))
    const drawer = screen.getByRole('complementary', { name: 'منوی کارفنسا' })
    expect(within(drawer).getByRole('region', { name: 'اپلیکیشن کارفنسا' })).toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'راهنمای نصب' })).toBeVisible()
    await userEvent.click(within(drawer).getByRole('button', { name: 'راهنمای نصب' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(drawer).toHaveClass('open')
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
  })

  it('keeps header navigation out of the footer and links only to existing help pages', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')
    renderWithProviders(
      <>
        <SiteHeader />
        <SiteFooter />
      </>,
    )

    const desktop = within(screen.getByRole('navigation', { name: 'منوی اصلی' })).getByRole(
      'link',
      {
        name: 'اخبار',
      },
    )
    await userEvent.click(screen.getByRole('button', { name: 'منو' }))
    const mobile = within(screen.getByRole('navigation', { name: 'بخش‌ها' })).getByRole('link', {
      name: 'اخبار',
    })
    const footer = within(screen.getByRole('contentinfo'))
    const bottomBar = footer.getByRole('navigation', { name: 'شبکه‌های اجتماعی کارفنسا' })
    expect(bottomBar.parentElement).toHaveClass('footer-bottom-inner')
    for (const headerItem of ['اخبار', 'شرکت‌ها', 'صفحه اصلی', 'تماس با ما', 'ورود / ثبت‌نام']) {
      expect(footer.queryByRole('link', { name: headerItem })).not.toBeInTheDocument()
    }
    for (const social of [
      { name: 'تلگرام', href: 'https://t.me/karfansa' },
      { name: 'اینستاگرام', href: 'https://instagram.com/karfansa' },
      { name: 'لینکدین', href: 'https://linkedin.com/company/karfansa' },
      { name: 'ایکس', href: 'https://x.com/karfansa' },
    ]) {
      const link = within(bottomBar).getByRole('link', { name: social.name })
      expect(link).toHaveAttribute('href', social.href)
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(footer.queryByRole('link', { name: 'واتساپ' })).not.toBeInTheDocument()
    expect(footer.getByLabelText('جایگاه نماد اعتماد الکترونیکی')).toBeInTheDocument()
    expect(footer.getByLabelText('جایگاه نماد ساماندهی')).toBeInTheDocument()
    expect(footer.queryByRole('link', { name: 'مرکز پشتیبانی' })).toHaveAttribute(
      'href',
      '/account/support/',
    )
    expect(footer.getByRole('link', { name: 'ثبت درخواست پشتیبانی' })).toHaveAttribute(
      'href',
      '/account/support/?new=1',
    )
    expect(footer.getByRole('link', { name: 'پرسش‌های متداول' })).toHaveAttribute(
      'href',
      '/contact/#contact-faq-title',
    )
    for (const link of [desktop, mobile]) {
      expect(link).toHaveAttribute('href', 'https://karfansa.news.ir')
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
  })

  it('hides login and registration actions for a signed-in user', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input)
        const data = url.endsWith('/v1/auth/me')
          ? {
              email: 'user@example.com',
              phone: '+989121234567',
              first_name: 'سارا',
              last_name: 'احمدی',
              date_joined: '2026-01-01T00:00:00Z',
            }
          : { results: [] }
        return { ok: true, status: 200, json: async () => data }
      }),
    )
    renderWithProviders(<SiteHeader />)

    await waitFor(() => {
      expect(screen.queryByText('ورود / ثبت‌نام')).not.toBeInTheDocument()
      expect(screen.queryByText('ثبت‌نام')).not.toBeInTheDocument()
    })
  })
})

describe('SiteHeader navigation and search', () => {
  it.each(['/companies/', '/companies/example-company'])(
    'marks the companies route active at %s',
    async (route) => {
      vi.stubEnv('VITE_USE_MOCK', 'true')
      renderWithProviders(<SiteHeader />, { route })

      const desktop = within(screen.getByRole('navigation', { name: 'منوی اصلی' })).getByRole(
        'link',
        {
          name: 'شرکت‌ها',
        },
      )
      expect(desktop).toHaveAttribute('aria-current', 'page')

      await userEvent.click(screen.getByRole('button', { name: 'منو' }))
      const drawer = screen.getByRole('complementary', { name: 'منوی کارفنسا' })
      expect(within(drawer).getByRole('link', { name: 'شرکت‌ها' })).toHaveAttribute(
        'aria-current',
        'page',
      )
    },
  )

  it('opens and closes the drawer with its controls, Escape, and route navigation', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')
    renderWithProviders(<SiteHeader />)
    const menu = screen.getByRole('button', { name: 'منو' })
    const drawer = screen.getByRole('complementary', { name: 'منوی کارفنسا' })

    expect(menu).toHaveAttribute('aria-controls', drawer.id)
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(menu)
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(drawer).toHaveClass('open')
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(drawer).not.toHaveClass('open')
    expect(document.body.style.overflow).toBe('')

    await userEvent.click(menu)
    await userEvent.click(within(drawer).getByRole('link', { name: 'شرکت‌ها' }))
    expect(drawer).not.toHaveClass('open')
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(within(drawer).getByRole('link', { name: 'شرکت‌ها' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('wraps keyboard focus between the first and last drawer controls', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')
    renderWithProviders(<SiteHeader />)
    await userEvent.click(screen.getByRole('button', { name: 'منو' }))

    const drawer = screen.getByRole('complementary', { name: 'منوی کارفنسا' })
    const controls = Array.from(
      drawer.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )
    for (const control of controls) {
      // jsdom has no layout; mark only drawer controls visible for the focus-trap check.
      control.getClientRects = () => [new DOMRect()] as unknown as DOMRectList
    }
    const first = controls[0]
    const last = controls[controls.length - 1]

    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(first).toHaveFocus()

    first.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(last).toHaveFocus()
  })

  it('keeps the slash shortcut and uses a current search placeholder', () => {
    vi.stubEnv('VITE_USE_MOCK', 'true')
    renderWithProviders(<SiteHeader />)
    const search = document.getElementById('q') as HTMLInputElement

    expect(search.placeholder).toContain('شرکت‌ها')
    expect(search.placeholder).not.toContain('نمادهای بورسی')
    fireEvent.keyDown(document, { key: '/' })
    expect(search).toHaveFocus()
  })
})
