import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AppLink } from '@/components/AppLink'
import { useAuth } from '@/features/auth/useAuth'
import { NotificationBell } from '@/features/inquiries/NotificationBell'
import { Icon } from '@/features/home/icons'
import { SearchForm } from '@/features/home/SearchForm'
import { useTehranClock } from '@/lib/hooks'
import { isActiveNavRoute, NAV, SOCIAL, TOP_LINKS, URLS } from '@/lib/site'
import { PwaInstallButton } from '@/pwa/PwaInstallButton'
import { Logo } from './Logo'
import { MobileDrawer } from './MobileDrawer'

export function SiteHeader() {
  const clock = useTehranClock()
  const { pathname } = useLocation()
  const { data: user } = useAuth()
  const [drawerState, setDrawerState] = useState({ open: false, path: pathname })
  const drawerOpen = drawerState.open && drawerState.path === pathname
  const burgerRef = useRef<HTMLButtonElement>(null)

  const closeDrawer = useCallback(() => {
    setDrawerState({ open: false, path: pathname })
    if (burgerRef.current?.getClientRects().length) {
      burgerRef.current.focus({ preventScroll: true })
    }
  }, [pathname])

  // Preserve the site's search shortcut, including while the drawer is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        e.key !== '/' ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        target?.isContentEditable ||
        /INPUT|TEXTAREA|SELECT/.test(target?.tagName ?? '') ||
        document.querySelector('dialog[open]')
      )
        return
      e.preventDefault()
      document.getElementById(drawerOpen ? 'dq' : 'q')?.focus({ preventScroll: true })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  return (
    <>
      <div className="topbar">
        <div className="wrap">
          <div className="date">
            <Icon name="calendar" />
            <span>{clock.today}</span>
            <span className="sep" />
            <span className="tm">
              <i />
              <span>{clock.time}</span>
            </span>
          </div>
          <div className="links">
            {TOP_LINKS.map((link) => (
              <AppLink key={link.href} href={link.href}>
                {link.label}
              </AppLink>
            ))}
            <div className="soc2" aria-label="شبکه‌های اجتماعی">
              {SOCIAL.filter((social) => social.icon !== 'whatsapp').map((social) => (
                <a
                  key={social.icon}
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                >
                  <Icon name={social.icon} />
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="site-header-shell">
        <header className="masthead">
          <div className="wrap masthead-inner">
            <Logo />
            <SearchForm variant="masthead" />
            <div className="mast-tools">
              <PwaInstallButton className="pwa-header-install" />
              <NotificationBell enabled={Boolean(user)} />
              {user ? (
                <AppLink className="btn login" href="/account/" aria-label="پنل کاربری">
                  <Icon name="user" />
                  <span>پنل کاربری</span>
                </AppLink>
              ) : (
                <AppLink className="btn login" href={URLS.login} aria-label="ورود / ثبت‌نام">
                  <Icon name="user" />
                  <span className="desktop-label">ورود / ثبت‌نام</span>
                  <span className="mobile-label">ثبت‌نام</span>
                </AppLink>
              )}
              <button
                ref={burgerRef}
                type="button"
                className="iconbtn burger"
                aria-label="منو"
                aria-controls="site-navigation-drawer"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerState({ open: true, path: pathname })}
              >
                <Icon name="menu" />
              </button>
            </div>
          </div>
        </header>
        <nav className="navbar" aria-label="منوی اصلی">
          <div className="wrap">
            <div className="mainnav">
              {NAV.map((item) => {
                const active = isActiveNavRoute(item.href, pathname)
                return (
                  <AppLink
                    key={item.href}
                    href={item.href}
                    className={active ? 'on' : ''}
                    aria-current={active ? 'page' : undefined}
                  >
                    {item.label}
                    {item.live && <span className="nb">زنده</span>}
                  </AppLink>
                )
              })}
            </div>
          </div>
        </nav>
      </div>

      <MobileDrawer
        open={drawerOpen}
        onClose={closeDrawer}
        today={clock.today}
        time={clock.time}
        authenticated={Boolean(user)}
      />
    </>
  )
}
