import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { AppLink } from '@/components/AppLink'
import { SearchForm } from '@/features/home/SearchForm'
import { Icon } from '@/features/home/icons'
import { DRAWER_LINKS, isActiveNavRoute, NAV, SOCIAL, TRENDING, URLS } from '@/lib/site'
import { Logo } from './Logo'
import { PwaPromoCard } from '@/pwa/PwaInstallButton'

interface Props {
  open: boolean
  onClose: () => void
  today: string
  time: string
  authenticated: boolean
}

export function MobileDrawer({ open, onClose, today, time, authenticated }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const asideRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()

  // `inert` keeps the closed drawer out of the tab order. React 18 has no prop for it, so set it directly.
  useEffect(() => {
    if (asideRef.current) asideRef.current.inert = !open
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    // The panel starts as inert and offscreen. Wait for its opening styles before
    // moving focus, otherwise Chromium may leave focus on the document body.
    const focusFrame = requestAnimationFrame(() => closeRef.current?.focus({ preventScroll: true }))
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
      if (e.key !== 'Tab' || !asideRef.current) return
      const controls = Array.from(
        asideRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0)
      if (!controls.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (
        e.shiftKey &&
        (document.activeElement === first || !asideRef.current.contains(document.activeElement))
      ) {
        e.preventDefault()
        last.focus()
      } else if (
        !e.shiftKey &&
        (document.activeElement === last || !asideRef.current.contains(document.activeElement))
      ) {
        e.preventDefault()
        first.focus()
      }
    }
    const mq = matchMedia('(min-width: 1200px)')
    const onMq = (e: MediaQueryListEvent) => {
      if (e.matches) onClose()
    }
    document.addEventListener('keydown', onKey)
    mq.addEventListener('change', onMq)
    return () => {
      cancelAnimationFrame(focusFrame)
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKey)
      mq.removeEventListener('change', onMq)
    }
  }, [open, onClose])

  return (
    <>
      <div className={'scrim' + (open ? ' open' : '')} onClick={onClose} aria-hidden="true" />
      <aside
        id="site-navigation-drawer"
        ref={asideRef}
        className={'drawer' + (open ? ' open' : '')}
        aria-label="منوی کارفنسا"
      >
        <div className="dh">
          <div className="row">
            <Logo />
            <button
              ref={closeRef}
              type="button"
              className="dclose"
              aria-label="بستن منو"
              onClick={onClose}
            >
              <Icon name="x" />
            </button>
          </div>
          <div className="dd">
            <Icon name="calendar" />
            <span>{today}</span>
            <b>
              <i />
              <span>{time}</span>
            </b>
          </div>
        </div>

        <div className="dscroll">
          <SearchForm variant="drawer" onDone={onClose} />
          <PwaPromoCard />

          <div className="dt">بخش‌ها</div>
          <nav className="dnav" aria-label="بخش‌ها">
            {NAV.map((n) => (
              <AppLink
                key={n.href}
                href={n.href}
                className={isActiveNavRoute(n.href, pathname) ? 'on' : ''}
                aria-current={isActiveNavRoute(n.href, pathname) ? 'page' : undefined}
                onClick={onClose}
              >
                <span className="ti">
                  <Icon name={n.icon} />
                </span>
                {n.label}
                {n.live && <span className="nb">زنده</span>}
                <Icon name="chev-l" className="ch" />
              </AppLink>
            ))}
          </nav>

          <div className="dt">موضوعات داغ</div>
          <div className="dchips">
            {TRENDING.map((t) => (
              <AppLink key={t.href} href={t.href} onClick={onClose}>
                {t.label}
              </AppLink>
            ))}
          </div>

          <div className="dt">کارفنسا</div>
          <div className="dlinks">
            {DRAWER_LINKS.map((l) => (
              <AppLink key={`${l.href}-${l.label}`} href={l.href} onClick={onClose}>
                {l.label}
              </AppLink>
            ))}
          </div>
        </div>

        <div className="dfoot">
          {authenticated ? (
            <AppLink className="btn" href="/account/" onClick={onClose}>
              <Icon name="user" />
              پنل کاربری
            </AppLink>
          ) : (
            <AppLink className="btn" href={URLS.login} onClick={onClose}>
              <Icon name="user" />
              ورود / ثبت‌نام
            </AppLink>
          )}
          <div className="row2">
            <div className="dsoc">
              {SOCIAL.map((s) => (
                <a
                  key={s.icon}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={s.label}
                >
                  <Icon name={s.icon} />
                </a>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
