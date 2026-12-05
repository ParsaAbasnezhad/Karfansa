import { lazy, Suspense, useEffect, useRef } from 'react'
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  matchPath,
  useLocation,
  useParams,
  type Location,
} from 'react-router-dom'
import { RootLayout } from '@/components/layout/RootLayout'
import { SeoManager } from '@/seo/SeoManager'
import { AnalyticsManager } from '@/seo/AnalyticsManager'
import { ManagementLayout } from '@/components/management/ManagementLayout'
import { HomePage } from '@/features/home/HomePage'
import { NotFoundPage } from '@/features/search/NotFoundPage'
import { SearchPage } from '@/features/search/SearchPage'
import { AboutPage } from '@/features/about/AboutPage'
import { ContactPage } from '@/features/about/ContactPage'
import { AuthPage } from '@/features/auth/AuthPage'
const AccountPage = lazy(() => import('@/features/account/AccountPage').then(m => ({ default: m.AccountPage })))
const BusinessDashboardPage = lazy(() => import('@/features/business/BusinessDashboardPage').then(m => ({ default: m.BusinessDashboardPage })))
const CompanyRegistrationWizard = lazy(() => import('@/features/business/CompanyRegistrationWizard').then(m => ({ default: m.CompanyRegistrationWizard })))
const IndividualRegistrationWizard = lazy(() => import('@/features/business/IndividualRegistrationWizard').then(m => ({ default: m.IndividualRegistrationWizard })))
const TransportRegistrationWizard = lazy(() => import('@/features/business/TransportRegistrationWizard').then(m => ({ default: m.TransportRegistrationWizard })))
const CompaniesPage = lazy(() => import('@/features/companies/CompaniesPage').then(m => ({ default: m.CompaniesPage })))
const CompanyProfilePage = lazy(() => import('@/features/companies/CompanyProfilePage').then(m => ({ default: m.CompanyProfilePage })))
const IndividualsPage = lazy(() => import('@/features/individuals/IndividualsPage').then(m => ({ default: m.IndividualsPage })))
const IndividualProfilePage = lazy(() => import('@/features/individuals/IndividualProfilePage').then(m => ({ default: m.IndividualProfilePage })))
const GuestTrackPage = lazy(() => import('@/features/support/GuestTrackPage').then(m => ({ default: m.GuestTrackPage })))
const SupportCenterPage = lazy(() => import('@/features/support/SupportCenterPage').then(m => ({ default: m.SupportCenterPage })))
const TicketDetailPage = lazy(() => import('@/features/support/TicketDetailPage').then(m => ({ default: m.TicketDetailPage })))
const ProvincesPage = lazy(() => import('@/features/provinces/ProvincesPage').then(m => ({ default: m.ProvincesPage })))
const ProvinceDetailPage = lazy(() => import('@/features/provinces/ProvinceDetailPage').then(m => ({ default: m.ProvinceDetailPage })))
const IndustriesPage = lazy(() => import('@/features/provinces/IndustriesPage').then(m => ({ default: m.IndustriesPage })))
const IndustryDetailPage = lazy(() => import('@/features/provinces/IndustryDetailPage').then(m => ({ default: m.IndustryDetailPage })))
const TradeOpportunitiesPage = lazy(() => import('@/features/trade/TradeOpportunitiesPage').then(m => ({ default: m.TradeOpportunitiesPage })))
const TradeOpportunityDetailPage = lazy(() => import('@/features/trade/TradeOpportunityDetailPage').then(m => ({ default: m.TradeOpportunityDetailPage })))
const ServicesDashboardPage = lazy(() => import('@/features/services/ServicesPages').then(m => ({ default: m.ServicesDashboardPage })))
const ServicesLandingPage = lazy(() => import('@/features/services/ServicesPages').then(m => ({ default: m.ServicesLandingPage })))
const ServicesListingFormPage = lazy(() => import('@/features/services/ServicesPages').then(m => ({ default: m.ServicesListingFormPage })))
const ServicesListingsPage = lazy(() => import('@/features/services/ServicesPages').then(m => ({ default: m.ServicesListingsPage })))
const ServicesProductDetailPage = lazy(() => import('@/features/services/ServicesPages').then(m => ({ default: m.ServicesProductDetailPage })))

const TransportationCompaniesPage = lazy(() =>
  import('@/features/transportation/TransportationCompaniesPage').then((mod) => ({
    default: mod.TransportationCompaniesPage,
  })),
)
const InquiryDashboardPage = lazy(() =>
  import('@/features/inquiries/InquiryDashboardPage').then((mod) => ({
    default: mod.InquiryDashboardPage,
  })),
)
const TransportationCompanyDetailPage = lazy(() =>
  import('@/features/transportation/TransportationCompanyDetailPage').then((mod) => ({
    default: mod.TransportationCompanyDetailPage,
  })),
)
const AnalysisArchivePage = lazy(() =>
  import('@/features/analysis/AnalysisPages').then((mod) => ({
    default: mod.AnalysisArchivePage,
  })),
)
const AnalysisDetailPage = lazy(() =>
  import('@/features/analysis/AnalysisPages').then((mod) => ({
    default: mod.AnalysisDetailPage,
  })),
)

function TransportationFallback() {
  return (
    <section className="tx-page" dir="rtl">
      <p>در حال بارگذاری بخش حمل‌ونقل…</p>
    </section>
  )
}

function AnalysisFallback() {
  return (
    <section className="analysis-page" dir="rtl" aria-busy="true">
      <p>در حال بارگذاری تحلیل و گزارش…</p>
    </section>
  )
}

const homeLocation = {
  pathname: '/',
  search: '',
  hash: '',
  state: null,
  key: 'auth-home',
} as Location

function isLoginPath(pathname: string) {
  return pathname.replace(/\/$/, '') === '/login'
}

const pageTitles: { paths: string[]; title: string }[] = [
  { paths: ['/business'], title: 'داشبورد کسب‌وکار' },
  { paths: ['/business/company/register'], title: 'ثبت شرکت' },
  { paths: ['/business/individual/register'], title: 'ثبت فعالیت فردی' },
  { paths: ['/business/transportation/register'], title: 'ثبت شرکت حمل‌ونقل' },
  { paths: ['/about'], title: 'درباره ما' },
  { paths: ['/contact'], title: 'تماس با ما' },
  { paths: ['/analysis', '/analysis/:slug'], title: 'تحلیل و گزارش' },
  { paths: ['/provinces', '/provinces/:slug'], title: 'استان‌ها' },
  { paths: ['/industries', '/industries/:slug'], title: 'مناطق و صنایع' },
  { paths: ['/trade', '/trade/:slug'], title: 'فرصت‌های تجاری' },
  { paths: ['/services', '/services/listings'], title: 'بازار محصولات' },
  { paths: ['/services/listings/new'], title: 'ثبت محصول' },
  { paths: ['/services/listings/:listingId/edit'], title: 'ویرایش محصول' },
  { paths: ['/services/listings/:slug'], title: 'جزئیات محصول' },
  { paths: ['/services/dashboard'], title: 'داشبورد محصولات' },
  { paths: ['/companies'], title: 'شرکت‌ها' },
  { paths: ['/companies/:slug'], title: 'پروفایل شرکت' },
  { paths: ['/transportation/companies'], title: 'شرکت‌های حمل‌ونقل' },
  { paths: ['/transportation/companies/:slug'], title: 'پروفایل شرکت حمل‌ونقل' },
  { paths: ['/individuals'], title: 'فعالان اقتصادی' },
  { paths: ['/individuals/:individualId'], title: 'پروفایل فعال اقتصادی' },
  { paths: ['/search'], title: 'جست‌وجو' },
  { paths: ['/account'], title: 'حساب کاربری' },
  { paths: ['/account/inquiries'], title: 'درخواست‌ها' },
  { paths: ['/join'], title: 'ثبت کسب‌وکار' },
  { paths: ['/account/support'], title: 'مرکز پشتیبانی' },
  { paths: ['/account/support/:ticketNumber'], title: 'جزئیات درخواست پشتیبانی' },
  { paths: ['/support/track'], title: 'پیگیری درخواست' },
  { paths: ['/login'], title: 'ورود و ثبت‌نام' },
]

function titleForPath(pathname: string) {
  if (pathname === '/') return 'کارفنسا | صفحه اصلی'
  const page = pageTitles.find(({ paths }) =>
    paths.some((path) => matchPath({ path, end: true }, pathname)),
  )
  return `${page?.title ?? 'صفحه پیدا نشد'} | کارفنسا`
}

function SellerLegacyRedirect() {
  const { sellerId = '' } = useParams()
  return <Navigate to={`/individuals/${encodeURIComponent(sellerId)}`} replace />
}

function LegacyRegistrationRedirect({ kind }: { kind?: 'company' | 'individual' | 'transportation' }) {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const requested = (kind || params.get('type') || params.get('kind') || params.get('identity') || '').toLowerCase()
  const target = requested === 'company'
    ? '/business/company/register'
    : requested === 'individual'
      ? '/business/individual/register'
      : requested === 'transportation' || requested === 'transport'
        ? '/business/transportation/register'
        : '/business'
  const query = new URLSearchParams()
  const step = params.get('step')
  if (target !== '/business' && step && /^[1-7]$/.test(step)) query.set('step', step)
  const draft = params.get('draft')
  if (target === '/business/company/register' && draft && /^[0-9a-f-]{36}$/i.test(draft)) query.set('draft', draft)
  return <Navigate to={`${target}${query.size ? `?${query}` : ''}`} replace />
}

function AppRoutes() {
  const location = useLocation()
  const siteRef = useRef<HTMLDivElement>(null)
  const loginOpen = isLoginPath(location.pathname)
  const background = (location.state as { backgroundLocation?: Location } | null)
    ?.backgroundLocation
  const siteLocation = loginOpen ? (background ?? homeLocation) : location

  useEffect(() => {
    document.title = titleForPath(location.pathname)
  }, [location.pathname])

  useEffect(() => {
    const site = siteRef.current
    if (!site) return
    if (loginOpen) site.setAttribute('inert', '')
    else site.removeAttribute('inert')
    const previous = document.body.style.overflow
    if (loginOpen) document.body.style.overflow = 'hidden'
    return () => {
      site.removeAttribute('inert')
      document.body.style.overflow = previous
    }
  }, [loginOpen])

  return (
    <>
      <SeoManager />
      <AnalyticsManager />
      <div ref={siteRef} className={loginOpen ? 'site-under-auth' : undefined}>
        <Suspense fallback={<p dir="rtl" aria-busy="true">در حال بارگذاری صفحه…</p>}>
        <Routes location={siteLocation}>
          <Route element={<ManagementLayout />}>
            <Route path="/business" element={<BusinessDashboardPage />} />
            <Route path="/business/company/register" element={<CompanyRegistrationWizard />} />
            <Route path="/business/individual/register" element={<IndividualRegistrationWizard />} />
            <Route path="/business/transportation/register" element={<TransportRegistrationWizard />} />
            <Route path="/account" element={<AccountPage />} />
            <Route
              path="/account/inquiries"
              element={
                <Suspense fallback={<p dir="rtl">در حال بارگذاری درخواست‌ها…</p>}>
                  <InquiryDashboardPage />
                </Suspense>
              }
            />
          </Route>
          <Route path="/" element={<RootLayout />}>
            <Route index element={<HomePage />} />
            <Route path="about" element={<AboutPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route
              path="analysis"
              element={
                <Suspense fallback={<AnalysisFallback />}>
                  <AnalysisArchivePage />
                </Suspense>
              }
            />
            <Route
              path="analysis/:slug"
              element={
                <Suspense fallback={<AnalysisFallback />}>
                  <AnalysisDetailPage />
                </Suspense>
              }
            />
            <Route path="provinces" element={<ProvincesPage />} />
            <Route path="provinces/:slug" element={<ProvinceDetailPage />} />
            <Route path="industries" element={<IndustriesPage />} />
            <Route path="industries/:slug" element={<IndustryDetailPage />} />
            <Route path="trade" element={<TradeOpportunitiesPage />} />
            <Route path="trade/:slug" element={<TradeOpportunityDetailPage />} />
            <Route path="services" element={<ServicesLandingPage />} />
            <Route path="services/listings" element={<ServicesListingsPage />} />
            <Route path="services/listings/new" element={<ServicesListingFormPage />} />
            <Route path="services/listings/:listingId/edit" element={<ServicesListingFormPage />} />
            <Route path="services/listings/:slug" element={<ServicesProductDetailPage />} />
            <Route path="services/sellers/:sellerId" element={<SellerLegacyRedirect />} />
            <Route path="services/dashboard" element={<ServicesDashboardPage />} />
            <Route path="companies" element={<CompaniesPage />} />
            <Route path="companies/:slug" element={<CompanyProfilePage />} />
            <Route
              path="transportation/companies"
              element={
                <Suspense fallback={<TransportationFallback />}>
                  <TransportationCompaniesPage />
                </Suspense>
              }
            />
            <Route
              path="transportation/companies/:slug"
              element={
                <Suspense fallback={<TransportationFallback />}>
                  <TransportationCompanyDetailPage />
                </Suspense>
              }
            />
            <Route
              path="transportation"
              element={<Navigate to="/transportation/companies" replace />}
            />
            <Route path="transport" element={<Navigate to="/transportation/companies" replace />} />
            <Route path="transport/register" element={<LegacyRegistrationRedirect kind="transportation" />} />
            <Route path="individuals" element={<IndividualsPage />} />
            <Route path="individuals/:individualId" element={<IndividualProfilePage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="join" element={<LegacyRegistrationRedirect />} />
            <Route path="register-company" element={<LegacyRegistrationRedirect kind="company" />} />
            <Route path="register-individual" element={<LegacyRegistrationRedirect kind="individual" />} />
            <Route path="account/support" element={<SupportCenterPage />} />
            <Route path="account/support/:ticketNumber" element={<TicketDetailPage />} />
            <Route path="support/track" element={<GuestTrackPage />} />
            <Route path="login" element={null} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
        </Suspense>
      </div>
      {loginOpen && <AuthPage />}
    </>
  )
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
