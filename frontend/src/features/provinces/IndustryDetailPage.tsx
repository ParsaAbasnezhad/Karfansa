import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { apiGet, ApiError } from '@/lib/api-client'
import { formatNumber } from '@/lib/format'
import type { IndustryProfileDetail } from './types'
import { IndustryAdvantageIcon } from './IndustryArt'
import {
  ActivityLevelBadge,
  IndustryImage,
  capacityLabel,
  hasText,
} from './industry-shared'
import './industries.css'
import './industry-detail.css'

export function IndustryDetailPage() {
  const { slug = '' } = useParams()

  const detail = useQuery({
    queryKey: ['industry-profile', slug],
    enabled: Boolean(slug),
    queryFn: ({ signal }) =>
      apiGet<IndustryProfileDetail>(
        `/v1/geography/industry-profiles/${encodeURIComponent(slug)}/`,
        undefined,
        signal,
      ),
  })

  useEffect(() => {
    if (detail.data?.name_fa) {
      document.title = `${detail.data.name_fa} | کارفنسا`
      return
    }
    document.title = 'جزئیات صنعت | کارفنسا'
  }, [detail.data?.name_fa])

  if (detail.isPending) {
    return (
      <main className="industry-detail-page" dir="rtl" aria-busy="true">
        <p className="industries-state">در حال دریافت اطلاعات صنعت…</p>
      </main>
    )
  }

  if (detail.isError) {
    const notFound = detail.error instanceof ApiError && detail.error.status === 404
    return (
      <main className="industry-detail-page" dir="rtl">
        <div className="industries-state" role="alert">
          {notFound ? 'این صنعت منتشر نشده یا وجود ندارد.' : 'دریافت اطلاعات صنعت ممکن نشد.'}
          <div className="industry-detail-actions">
            {!notFound && (
              <button type="button" onClick={() => void detail.refetch()}>
                تلاش دوباره
              </button>
            )}
            <Link to="/industries/">بازگشت به فهرست صنایع</Link>
          </div>
        </div>
      </main>
    )
  }

  const data = detail.data
  const advantages = data.province_activities.filter((item) =>
    hasText(item.competitive_advantage),
  )

  return (
    <main className="industry-detail-page" dir="rtl">
      <nav className="industry-detail-breadcrumb" aria-label="مسیر صفحه">
        <Link to="/industries/">فهرست صنایع</Link>
        <span aria-hidden="true">/</span>
        <span>{data.name_fa}</span>
      </nav>

      <header className="industry-detail-hero">
        <IndustryImage
          className="industry-detail-image"
          src={data.image}
          alt={data.name_fa}
          category={data.category}
        />
        <div className="industry-detail-intro">
          {hasText(data.category_display) && (
            <span className="industry-category">{data.category_display}</span>
          )}
          <h1>{data.name_fa}</h1>
          {hasText(data.name_en) && <p className="industry-name-en">{data.name_en}</p>}
          {hasText(data.description) && <p>{data.description}</p>}
          <dl className="industry-detail-summary">
            <div>
              <dt>استان‌های فعال</dt>
              <dd>{formatNumber(data.province_count)}</dd>
            </div>
            {data.products.length > 0 && (
              <div>
                <dt>محصولات مرتبط</dt>
                <dd>{formatNumber(data.products.length)}</dd>
              </div>
            )}
          </dl>
        </div>
      </header>

      {data.products.length > 0 && (
        <section className="industry-detail-section" aria-labelledby="industry-products-title">
          <h2 id="industry-products-title">محصولات مرتبط</h2>
          <ul className="industry-product-list">
            {data.products.map((product) => (
              <li key={product.id}>
                <span>{product.name_fa}</span>
                {hasText(product.name_en) && <small>{product.name_en}</small>}
                {hasText(product.description) && <p>{product.description}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.province_activities.length > 0 && (
        <section className="industry-detail-section" aria-labelledby="industry-provinces-title">
          <h2 id="industry-provinces-title">استان‌های فعال</h2>
          <div className="industry-province-grid">
            {data.province_activities.map((item) => {
              const capacity = capacityLabel(
                item.production_capacity,
                item.production_capacity_unit,
                formatNumber,
              )
              return (
                <article className="industry-province-card" key={item.id}>
                  <div className="industry-province-card-head">
                    <h3>
                      <Link to={`/provinces/${item.province_slug}/`}>
                        {item.province_name_fa}
                      </Link>
                    </h3>
                    <ActivityLevelBadge
                      level={item.activity_level}
                      label={item.activity_level_display}
                    />
                  </div>
                  {hasText(item.description) && <p>{item.description}</p>}
                  <dl className="industry-facts">
                    {capacity && (
                      <div>
                        <dt>ظرفیت تولید</dt>
                        <dd>{capacity}</dd>
                      </div>
                    )}
                    {item.updated_year !== null && (
                      <div>
                        <dt>آخرین به‌روزرسانی</dt>
                        <dd>{formatNumber(item.updated_year)}</dd>
                      </div>
                    )}
                  </dl>
                  {hasText(item.competitive_advantage) && (
                    <div className="industry-advantage">
                      <IndustryAdvantageIcon />
                      <span>مزیت رقابتی استان {item.province_name_fa}</span>
                      <p>{item.competitive_advantage}</p>
                    </div>
                  )}
                  {item.active_cities.length > 0 && (
                    <div className="industry-detail-group">
                      <strong>شهرهای فعال</strong>
                      <ul className="industry-tags">
                        {item.active_cities.map((city) => (
                          <li key={city.id}>{city.name_fa}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(hasText(item.source) || hasText(item.source_url)) && (
                    <footer className="industry-source">
                      <div>
                        <span>منبع اطلاعات</span>
                        {hasText(item.source) && <p>{item.source}</p>}
                      </div>
                      {hasText(item.source_url) && (
                        <a href={item.source_url} target="_blank" rel="noreferrer">
                          مشاهدهٔ منبع <span aria-hidden="true">↗</span>
                        </a>
                      )}
                    </footer>
                  )}
                </article>
              )
            })}
          </div>
        </section>
      )}

      {advantages.length > 0 && (
        <section
          className="industry-detail-section industry-advantages-board"
          aria-labelledby="industry-advantages-title"
        >
          <h2 id="industry-advantages-title">مزیت‌های رقابتی به تفکیک استان</h2>
          <p className="industry-section-note">
            هر مزیت فقط برای استان مرتبط نمایش داده می‌شود و به‌عنوان مزیت سراسری صنعت در نظر گرفته
            نمی‌شود.
          </p>
          <ul className="industry-advantages-list">
            {advantages.map((item) => (
              <li key={`advantage-${item.id}`}>
                <Link to={`/provinces/${item.province_slug}/`}>{item.province_name_fa}</Link>
                <p>{item.competitive_advantage}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
