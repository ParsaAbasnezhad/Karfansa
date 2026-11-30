import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useIranProvinces, useProvinceCities } from '@/features/account/geography'
import transportationHero from '@/assets/section-heroes/transportation-banner.svg'
import { SectionHero } from '@/components/SectionHero'
import {
  DirectoryEmpty,
  DirectoryError,
  DirectorySearch,
  Pagination,
} from '@/features/directory/shared'
import { useDocumentTitle } from '@/features/directory/detail-shared'
import { Icon } from '@/features/home/icons'
import { ApiError, apiGet } from '@/lib/api-client'
import { formatNumber } from '@/lib/format'
import { URLS } from '@/lib/site'
import { TRANSPORT_CATEGORY_ORDER, transportCategoryTitle } from './icons'
import { TransportationCompanyCard } from './TransportationCompanyCard'
import { TransportCardSkeleton } from './TransportCardSkeleton'
import {
  emptyTransportFilters,
  transportFilterCount,
  transportIsNarrowed,
  useTransportQueryState,
  type TransportFiltersState,
} from './filters'
import type { TransportCompanyPage, TransportMode } from './types'
import './transportation.css'

const PAGE_SIZE = 12
const SERVICE_OPTIONS = [
  { value: 'tracking_available', label: 'رهگیری محموله' },
  { value: 'insurance_available', label: 'بیمه بار' },
  { value: 'customs_services', label: 'خدمات گمرکی' },
] as const

function serviceLabel(value: string) {
  return SERVICE_OPTIONS.find((item) => item.value === value)?.label ?? value
}

function TransportFiltersForm({
  state,
  modes,
  onSubmit,
  onClear,
}: {
  state: TransportFiltersState
  modes: TransportMode[]
  onSubmit: (next: TransportFiltersState) => void
  onClear: () => void
}) {
  const provinces = useIranProvinces()
  const [draft, setDraft] = useState(state)
  const cities = useProvinceCities(draft.province)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit({ ...draft, page: 1 })
  }

  return (
    <form className="tx-filter-form" onSubmit={submit}>
      <div className="tx-filter-grid">
        <label className="tx-filter-field">
          <span>نوع حمل</span>
          <select
            value={draft.type}
            onChange={(event) => setDraft({ ...draft, type: event.target.value })}
          >
            <option value="">همه دسته‌ها</option>
            {modes.map((mode) => (
              <option key={mode.code} value={mode.code}>
                {mode.name_fa}
              </option>
            ))}
          </select>
        </label>
        <label className="tx-filter-field">
          <span>استان</span>
          <select
            value={draft.province}
            onChange={(event) => setDraft({ ...draft, province: event.target.value, city: '' })}
          >
            <option value="">همه استان‌ها</option>
            {(Array.isArray(provinces.data) ? provinces.data : []).map((item) => (
              <option key={item.id} value={String(item.id)}>
                {item.name_fa}
              </option>
            ))}
          </select>
        </label>
        <label className="tx-filter-field">
          <span>شهر</span>
          <select
            value={draft.city}
            disabled={!draft.province}
            onChange={(event) => setDraft({ ...draft, city: event.target.value })}
          >
            <option value="">{draft.province ? 'همه شهرها' : 'ابتدا استان را انتخاب کنید'}</option>
            {(Array.isArray(cities.data) ? cities.data : []).map((item) => (
              <option key={item.id} value={String(item.id)}>
                {item.name_fa}
              </option>
            ))}
          </select>
        </label>
        <label className="tx-filter-field">
          <span>محدوده فعالیت</span>
          <select
            value={draft.coverage}
            onChange={(event) => setDraft({ ...draft, coverage: event.target.value })}
          >
            <option value="">همه محدوده‌ها</option>
            <option value="domestic">داخلی</option>
            <option value="international">بین‌المللی</option>
          </select>
        </label>
        <label className="tx-filter-field">
          <span>خدمات</span>
          <select
            value={draft.service}
            onChange={(event) => setDraft({ ...draft, service: event.target.value })}
          >
            <option value="">همه خدمات</option>
            {SERVICE_OPTIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="tx-filter-field">
          <span>وضعیت اعتبار</span>
          <select
            value={draft.verified}
            onChange={(event) => setDraft({ ...draft, verified: event.target.value })}
          >
            <option value="">همه شرکت‌ها</option>
            <option value="true">فقط تأییدشده</option>
          </select>
        </label>
        <label className="tx-filter-field tx-filter-sort">
          <span>ترتیب نمایش</span>
          <select
            value={draft.ordering}
            onChange={(event) => setDraft({ ...draft, ordering: event.target.value })}
          >
            <option value="">نام شرکت</option>
            <option value="newest">تازه‌ترین</option>
          </select>
        </label>
      </div>
      <div className="tx-filter-actions">
        <button className="tx-button tx-button-primary" type="submit">
          نمایش نتایج
        </button>
        <button className="tx-button tx-button-quiet" type="button" onClick={onClear}>
          بازنشانی فیلترها
        </button>
      </div>
    </form>
  )
}

function MobileFilterSheet({
  state,
  modes,
  onSubmit,
  onClear,
  onClose,
}: {
  state: TransportFiltersState
  modes: TransportMode[]
  onSubmit: (next: TransportFiltersState) => void
  onClear: () => void
  onClose: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.querySelector<HTMLButtonElement>('.tx-sheet-close')?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current()
      if (event.key !== 'Tab' || !panelRef.current) return
      const focusable = [
        ...panelRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), select:not(:disabled), input:not(:disabled)',
        ),
      ]
      const first = focusable[0]
      const last = focusable.at(-1)
      if (event.shiftKey && document.activeElement === first && last) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last && first) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown)
      previousFocus?.focus()
    }
  }, [])
  return (
    <div
      className="tx-sheet-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        className="tx-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tx-sheet-title"
      >
        <div className="tx-sheet-handle" aria-hidden="true" />
        <div className="tx-sheet-head">
          <div>
            <span className="tx-eyebrow">جست‌وجوی دقیق</span>
            <h2 id="tx-sheet-title">فیلتر شرکت‌ها</h2>
          </div>
          <button
            className="tx-sheet-close"
            type="button"
            aria-label="بستن فیلترها"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </div>
        <TransportFiltersForm state={state} modes={modes} onSubmit={onSubmit} onClear={onClear} />
      </div>
    </div>
  )
}

export function TransportationCompaniesPage() {
  const { state, write } = useTransportQueryState()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  useDocumentTitle(undefined, 'شرکت‌های حمل‌ونقل | کارفنسا')
  const modes = useQuery({
    queryKey: ['transport-modes'],
    queryFn: ({ signal }) =>
      apiGet<TransportMode[]>('/v1/transport-companies/transport-types/', undefined, signal),
  })
  const query = useQuery({
    queryKey: ['transport-companies', state],
    queryFn: ({ signal }) =>
      apiGet<TransportCompanyPage>(
        '/v1/transport-companies/',
        {
          search: state.q || undefined,
          transport_type: state.type || undefined,
          province: state.province || undefined,
          city: state.city || undefined,
          coverage: state.coverage || undefined,
          is_verified: state.verified === 'true' ? true : undefined,
          tracking_available: state.service === 'tracking_available' ? true : undefined,
          insurance_available: state.service === 'insurance_available' ? true : undefined,
          customs_services: state.service === 'customs_services' ? true : undefined,
          ordering: state.ordering || undefined,
          limit: PAGE_SIZE,
          offset: (state.page - 1) * PAGE_SIZE,
        },
        signal,
      ),
  })
  const totalPages = query.data ? Math.max(Math.ceil(query.data.count / PAGE_SIZE), 1) : 1
  const narrowed = transportIsNarrowed(state)
  const clearAll = () => {
    write(emptyTransportFilters)
    setMobileOpen(false)
    setAdvancedOpen(false)
  }
  const modeByCode = new Map((modes.data ?? []).map((item) => [item.code, item]))
  const categories = TRANSPORT_CATEGORY_ORDER.map((code) => modeByCode.get(code)).filter(
    (item): item is TransportMode => Boolean(item),
  )
  const provinces = useIranProvinces()
  const cities = useProvinceCities(state.province)
  const provinceName = (Array.isArray(provinces.data) ? provinces.data : []).find(
    (item) => String(item.id) === state.province,
  )?.name_fa
  const cityName = (Array.isArray(cities.data) ? cities.data : []).find(
    (item) => String(item.id) === state.city,
  )?.name_fa
  const chips: Array<{ key: string; label: string; clear: Partial<TransportFiltersState> }> = []
  if (state.q) chips.push({ key: 'q', label: `جست‌وجو: ${state.q}`, clear: { q: '' } })
  if (state.type)
    chips.push({
      key: 'type',
      label: transportCategoryTitle(state.type, modeByCode.get(state.type)?.name_fa),
      clear: { type: '' },
    })
  if (state.province)
    chips.push({
      key: 'province',
      label: provinceName || 'استان',
      clear: { province: '', city: '' },
    })
  if (state.city) chips.push({ key: 'city', label: cityName || 'شهر', clear: { city: '' } })
  if (state.coverage)
    chips.push({
      key: 'coverage',
      label: state.coverage === 'domestic' ? 'داخلی' : 'بین‌المللی',
      clear: { coverage: '' },
    })
  if (state.service)
    chips.push({ key: 'service', label: serviceLabel(state.service), clear: { service: '' } })
  if (state.verified === 'true')
    chips.push({ key: 'verified', label: 'فقط تأییدشده', clear: { verified: '' } })
  const applyFilters = (next: TransportFiltersState) => {
    write(next)
    setMobileOpen(false)
    setAdvancedOpen(false)
  }

  return (
    <section className="tx-page" dir="rtl">
      <div className="tx-container">
        <nav className="tx-breadcrumb" aria-label="مسیر صفحه">
          <Link to="/">خانه</Link>
          <Icon name="chev-l" />
          <span>شرکت‌های حمل‌ونقل</span>
        </nav>
        <SectionHero
          className="tx-hero dir-hero"
          visualVariant="directory"
          eyebrow="شبکه حمل‌ونقل کارفنسا"
          title="شرکت‌های حمل‌ونقل"
          description="شرکای لجستیکی معتبر را بر اساس تخصص، موقعیت و خدمات پیدا کنید."
          image={transportationHero}
          meta={
            query.data ? <span>{formatNumber(query.data.count)} شرکت در فهرست</span> : undefined
          }
        />
        <section className="tx-discovery" aria-label="جست‌وجو و فیلتر شرکت‌ها">
          <div className="tx-discovery-row">
            <div className="tx-search-wrap">
              <DirectorySearch
                value={state.q}
                busy={query.isFetching}
                placeholder="نام شرکت، خدمات یا موقعیت"
                onSearch={(q) => write({ ...state, q, page: 1 })}
              />
            </div>
            <label className="tx-quick-select">
              <span className="dir-sr">استان</span>
              <Icon name="pin" />
              <select
                aria-label="استان"
                value={state.province}
                onChange={(event) =>
                  write({ ...state, province: event.target.value, city: '', page: 1 })
                }
              >
                <option value="">همه استان‌ها</option>
                {(Array.isArray(provinces.data) ? provinces.data : []).map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.name_fa}
                  </option>
                ))}
              </select>
            </label>
            <label className="tx-quick-select">
              <span className="dir-sr">نوع حمل</span>
              <Icon name="truck" />
              <select
                aria-label="نوع حمل"
                value={state.type}
                onChange={(event) => write({ ...state, type: event.target.value, page: 1 })}
              >
                <option value="">همه انواع حمل</option>
                {categories.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name_fa}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="tx-more-filters tx-more-desktop"
              type="button"
              aria-expanded={advancedOpen}
              aria-controls="tx-advanced-filters"
              onClick={() => setAdvancedOpen(!advancedOpen)}
            >
              <Icon name="sliders" />
              <span>فیلترهای بیشتر</span>
              {transportFilterCount(state) > 0 && (
                <span className="tx-filter-count">{formatNumber(transportFilterCount(state))}</span>
              )}
            </button>
            <button
              className="tx-more-filters tx-more-mobile"
              type="button"
              onClick={() => setMobileOpen(true)}
            >
              <Icon name="sliders" />
              <span>فیلترها</span>
              {transportFilterCount(state) > 0 && (
                <span className="tx-filter-count">{formatNumber(transportFilterCount(state))}</span>
              )}
            </button>
          </div>

          {advancedOpen && (
            <div id="tx-advanced-filters" className="tx-advanced">
              <div className="tx-advanced-title">
                <Icon name="sliders" />
                <span>فیلترهای پیشرفته</span>
              </div>
              <TransportFiltersForm
                key={`${state.type}-${state.province}-${state.city}-${state.coverage}-${state.verified}-${state.service}-${state.ordering}`}
                state={state}
                modes={categories}
                onSubmit={applyFilters}
                onClear={clearAll}
              />
            </div>
          )}
        </section>
        <main id="tx-results" className={query.isFetching ? 'tx-results is-busy' : 'tx-results'}>
          <div className="tx-results-head">
            <div>
              <h2>
                شرکات حمل‌ونقل{' '}
                <span>
                  {query.isLoading
                    ? 'در حال بارگذاری…'
                    : `${formatNumber(query.data?.count ?? 0)} شرکت`}
                </span>
              </h2>
            </div>
            <label className="tx-sort">
              <Icon name="sliders" />
              <span className="dir-sr">مرتب‌سازی</span>
              <select
                aria-label="مرتب‌سازی"
                value={state.ordering}
                onChange={(event) => write({ ...state, ordering: event.target.value, page: 1 })}
              >
                <option value="">بر اساس نام</option>
                <option value="newest">تازه‌ترین</option>
              </select>
            </label>
          </div>
          {chips.length > 0 && (
            <div className="tx-active" aria-label="فیلترهای فعال">
              <ul>
                {chips.map((chip) => (
                  <li key={chip.key}>
                    <button
                      type="button"
                      onClick={() => write({ ...state, ...chip.clear, page: 1 })}
                    >
                      <span>{chip.label}</span>
                      <Icon name="x" />
                      <span className="dir-sr">حذف این فیلتر</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button className="tx-clear-all" type="button" onClick={clearAll}>
                پاک کردن همه
              </button>
            </div>
          )}
          {query.isLoading ? (
            <TransportCardSkeleton count={6} />
          ) : query.isError ? (
            <DirectoryError
              title="فهرست شرکت‌های حمل‌ونقل در دسترس نیست"
              message={
                query.error instanceof ApiError
                  ? query.error.message
                  : 'ارتباط با سرور برقرار نشد. اتصال را بررسی کنید و دوباره تلاش کنید.'
              }
              onRetry={() => void query.refetch()}
            />
          ) : !query.data?.items.length ? (
            <DirectoryEmpty
              title={
                narrowed
                  ? 'شرکتی با این مشخصات پیدا نشد'
                  : 'هنوز شرکت حمل‌ونقلی در فهرست عمومی نیست'
              }
              body={
                narrowed
                  ? 'عبارت جست‌وجو یا فیلترهای فعال را تغییر دهید تا نتایج بیشتری نمایش داده شوند.'
                  : 'به‌محض تأیید و انتشار پروفایل شرکت‌های حمل‌ونقل، این صفحه آن‌ها را نشان می‌دهد.'
              }
              action={
                <span className="tx-empty-actions">
                  {narrowed && (
                    <button className="tx-button tx-button-quiet" type="button" onClick={clearAll}>
                      پاک کردن فیلترها
                    </button>
                  )}
                  <Link className="tx-button tx-button-primary" to={URLS.registerTransport}>
                    ثبت شرکت حمل‌ونقل
                  </Link>
                </span>
              }
            />
          ) : (
            <div className={query.data.items.length === 1 ? 'tx-grid is-sparse' : 'tx-grid'}>
              {query.data.items.map((item) => (
                <TransportationCompanyCard key={item.id} item={item} />
              ))}
            </div>
          )}
          <Pagination
            page={state.page}
            totalPages={totalPages}
            onChange={(page) => write({ ...state, page })}
          />
        </main>
        <aside className="tx-band">
          <div className="tx-band-icon">
            <Icon name="building" />
          </div>
          <div>
            <h2>شرکت حمل‌ونقل دارید؟</h2>
            <p>پروفایل شرکت خود را ثبت کنید تا صاحبان بار و شرکای تجاری شما را پیدا کنند.</p>
          </div>
          <Link className="tx-button tx-button-primary" to={URLS.registerTransport}>
            ثبت شرکت <Icon name="arrow-l" />
          </Link>
        </aside>
      </div>
      {mobileOpen && (
        <MobileFilterSheet
          key={`${state.type}-${state.province}-${state.city}-${state.coverage}-${state.verified}-${state.service}-${state.ordering}`}
          state={state}
          modes={categories}
          onSubmit={applyFilters}
          onClear={clearAll}
          onClose={() => setMobileOpen(false)}
        />
      )}
    </section>
  )
}
