type PublicEvent =
  | 'search' | 'view_company' | 'view_product' | 'view_service'
  | 'view_transport_company' | 'view_trade_opportunity'
  | 'view_analysis_report' | 'generate_lead'

type Layer = unknown[]
declare global {
  interface Window {
    dataLayer?: Layer
    gtag?: (...args: unknown[]) => void
  }
}

const GA_ID = /^G-[A-Z0-9]{6,15}$/.test(import.meta.env.VITE_GA_MEASUREMENT_ID ?? '')
  ? import.meta.env.VITE_GA_MEASUREMENT_ID : ''
const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/.test(import.meta.env.VITE_GTM_ID ?? '')
  ? import.meta.env.VITE_GTM_ID : ''

export const trackingAvailable = import.meta.env.PROD && Boolean(GTM_ID || GA_ID)
export const consentKey = 'karfansa-analytics-consent'
let started = false
let lastPage = ''
let sessionConsent: string | null = null

function isPublicPath(path: string) {
  if (path === '/' || ['/about', '/contact', '/companies', '/individuals', '/transportation/companies', '/industries', '/provinces', '/services', '/services/listings', '/trade', '/analysis', '/search'].includes(path)) return true
  if (/^\/services\/listings\/[^/]+$/.test(path) && path !== '/services/listings/new') return true
  return /^\/(companies|individuals|industries|provinces|trade|analysis)\/[^/]+$/.test(path)
    || /^\/transportation\/companies\/[^/]+$/.test(path)
}

export function readAnalyticsConsent() {
  if (sessionConsent) return sessionConsent
  try { return localStorage.getItem(consentKey) } catch { return null }
}

export function startAnalytics() {
  if (!trackingAvailable || started || readAnalyticsConsent() !== 'granted') return
  started = true
  window.dataLayer = window.dataLayer ?? []
  const script = document.createElement('script')
  script.async = true
  if (GTM_ID) {
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' })
    script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`
  } else {
    window.gtag = (...args: unknown[]) => { window.dataLayer?.push(args) }
    window.gtag('js', new Date())
    window.gtag('config', GA_ID, { send_page_view: false, anonymize_ip: true })
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`
  }
  document.head.append(script)
}

export function trackPage(path: string) {
  path = path.split(/[?#]/, 1)[0]
  if (!isPublicPath(path)) return
  if (!started || path === lastPage) return
  lastPage = path
  const context = publicContext(path)
  if (GTM_ID) window.dataLayer?.push({ event: 'page_view', ...context })
  else window.gtag?.('event', 'page_view', context)
  const event: PublicEvent | null = path.startsWith('/companies/') ? 'view_company'
    : path.startsWith('/transportation/companies/') ? 'view_transport_company'
    : path.startsWith('/trade/') ? 'view_trade_opportunity'
    : path.startsWith('/analysis/') ? 'view_analysis_report'
    : path === '/search' ? 'search' : null
  if (event) trackPublicEvent(event)
}

let lastListing = ''
export function trackListingView(path: string, kind: 'product' | 'service') {
  if (!started || path === lastListing) return
  lastListing = path
  trackPublicEvent(kind === 'service' ? 'view_service' : 'view_product')
}

export function trackPublicEvent(event: PublicEvent) {
  if (!started || !isPublicPath(window.location.pathname)) return
  const context = publicContext(window.location.pathname)
  if (GTM_ID) window.dataLayer?.push({ event, ...context })
  else window.gtag?.('event', event, context)
}

function publicContext(path: string) {
  const cleanPath = path.split(/[?#]/, 1)[0]
  return { page_path: cleanPath, page_location: `${window.location.origin}${cleanPath}`, page_referrer: '' }
}

export function setAnalyticsConsent(allowed: boolean) {
  sessionConsent = allowed ? 'granted' : 'denied'
  try { localStorage.setItem(consentKey, sessionConsent) } catch { /* session-only choice */ }
  if (allowed) startAnalytics()
}
