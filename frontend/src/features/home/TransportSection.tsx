import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { AppLink } from '@/components/AppLink'
import { URLS } from '@/lib/site'
import type { TransportFilter } from '@/lib/types'
import { TransportationCompanyCard } from '@/features/transportation/TransportationCompanyCard'
import { TRANSPORT_TABS, useTransportCompanies, type HomeTransportCompany } from './data'
import { Icon } from './icons'
import { ErrorBox, Tabs } from './parts'
import './home-transport.css'

function CompanyGrid({ companies }: { companies: HomeTransportCompany[] }) {
  const gridRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const grid = gridRef.current
    if (
      !grid ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    grid.classList.add('is-awaiting')
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          grid.classList.add('is-visible')
          grid.classList.remove('is-awaiting')
          observer.disconnect()
        }
      },
      { threshold: 0.05 },
    )
    observer.observe(grid)
    return () => {
      observer.disconnect()
      grid.classList.remove('is-awaiting')
    }
  }, [companies.length])

  return (
    <div ref={gridRef} className="hc-grid" aria-label="شرکت‌های حمل‌ونقل">
      {companies.slice(0, 8).map((company, index) => (
        <div
          className="hc-grid-cell"
          key={company.id}
          style={{ '--hc-index': index } as CSSProperties}
        >
          <TransportationCompanyCard item={company} />
        </div>
      ))}
    </div>
  )
}

export function TransportSection() {
  const [type, setType] = useState<TransportFilter>('all')
  const { data, isPending, isError, isPlaceholderData, refetch } = useTransportCompanies(type)
  const tabs = TRANSPORT_TABS.map((tab) => ({
    ...tab,
    count: data?.counts?.[tab.key === 'log' ? 'warehouse' : tab.key],
  }))

  return (
    <section
      className="panel sec home-transport"
      id="transport"
      dir="rtl"
      aria-labelledby="home-transport-title"
    >
      <div className="hc-heading">
        <div className="hc-heading-copy">
          <span className="hc-heading-icon" aria-hidden="true">
            <Icon name="truck" />
          </span>
          <div>
            <h2 id="home-transport-title">شرکت‌های حمل‌ونقل</h2>
            <p>دسترسی به شرکت‌های معتبر و ارائه‌دهندگان خدمات حمل‌ونقل و لجستیک</p>
          </div>
        </div>
        <div className="hc-heading-actions">
          <AppLink
            className="hc-register-link"
            href={URLS.registerTransport}
            aria-label="ثبت شرکت حمل‌ونقل"
          >
            <span className="hc-register-full">ثبت شرکت حمل‌ونقل</span>
            <span className="hc-register-short" aria-hidden="true">
              ثبت شرکت
            </span>
          </AppLink>
          <AppLink
            className="hc-all-link"
            href={URLS.transportAll}
            aria-label="مشاهده همه شرکت‌های حمل‌ونقل"
          >
            <span className="hc-all-full">مشاهده همه شرکت‌های حمل‌ونقل</span>
            <span className="hc-all-short" aria-hidden="true">
              مشاهده همه
            </span>
            <Icon name="arrow-l" />
          </AppLink>
        </div>
      </div>

      <Tabs items={tabs} value={type} onChange={setType} label="نوع شرکت" />

      <div className="hc-results" aria-busy={isPending || isPlaceholderData} aria-live="polite">
        {isError ? (
          <ErrorBox onRetry={() => void refetch()} />
        ) : isPending || !data ? (
          <div className="hc-grid hc-skeletons" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <div className="hc-skeleton" key={index}>
                <span className="hc-skeleton-media" />
                <span className="hc-skeleton-line is-title" />
                <span className="hc-skeleton-line is-short" />
                <span className="hc-skeleton-line" />
                <span className="hc-skeleton-line" />
                <span className="hc-skeleton-action" />
              </div>
            ))}
          </div>
        ) : data.items.length ? (
          <div className={isPlaceholderData ? 'hc-results-stale' : undefined}>
            <CompanyGrid companies={data.items} />
          </div>
        ) : (
          <div className="hc-empty" role="status">
            <Icon name="building" />
            <p>در حال حاضر شرکتی برای نمایش در این دسته ثبت نشده است.</p>
            <AppLink href={URLS.transportAll}>مشاهده فهرست شرکت‌ها</AppLink>
          </div>
        )}
      </div>
    </section>
  )
}
