import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { SectionHero } from '@/components/SectionHero'
import industriesHeroImage from '@/assets/section-heroes/industries.svg'
import { apiGet } from '@/lib/api-client'
import { formatNumber } from '@/lib/format'
import type {
  IndustryCategoryOption,
  IndustryProfilePage,
  ProvinceSummary,
} from './types'
import { IndustryEmptyArt } from './IndustryArt'
import {
  ActivityLevelBadge,
  IndustryCardSkeleton,
  IndustryImage,
  SectionEmpty,
  hasText,
} from './industry-shared'
import './industries.css'

const PAGE_SIZE = 12

export function IndustriesPage() {
  const [provinceSlug, setProvinceSlug] = useState('')
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [submittedSearch, setSubmittedSearch] = useState('')
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    document.title = 'فهرست صنایع | کارفنسا'
  }, [])

  useEffect(() => {
    setOffset(0)
  }, [provinceSlug, category, submittedSearch])

  const provinces = useQuery({
    queryKey: ['iran-province-directory'],
    queryFn: ({ signal }) =>
      apiGet<ProvinceSummary[]>('/v1/geography/provinces/', { country: 'IR' }, signal),
  })
  const categories = useQuery({
    queryKey: ['industry-categories'],
    queryFn: ({ signal }) =>
      apiGet<IndustryCategoryOption[]>('/v1/geography/industry-categories/', undefined, signal),
  })
  const industries = useQuery({
    queryKey: ['industry-profiles', provinceSlug, category, submittedSearch, offset],
    queryFn: ({ signal }) =>
      apiGet<IndustryProfilePage>(
        '/v1/geography/industry-profiles/',
        {
          province: provinceSlug || undefined,
          category: category || undefined,
          q: submittedSearch || undefined,
          limit: PAGE_SIZE,
          offset,
        },
        signal,
      ),
  })

  const publishedProvinces = useMemo(
    () => (provinces.data ?? []).filter((province) => province.is_published),
    [provinces.data],
  )

  const total = industries.data?.count ?? 0
  const pageItems = industries.data?.items ?? []
  const pageStart = total === 0 ? 0 : offset + 1
  const pageEnd = Math.min(offset + PAGE_SIZE, total)
  const hasFilters = Boolean(provinceSlug || category || submittedSearch)

  return (
    <main className="industries-page" dir="rtl">
      <SectionHero
        className="industries-hero"
        visualVariant="industries"
        eyebrow="نقشهٔ تولید ایران"
        title="فهرست صنایع"
        description="جست‌وجو در صنایع منتشرشده، محصولات مرتبط و استان‌های فعال."
        image={industriesHeroImage}
        meta={
          <>
            <span>داده‌های مستند استانی</span>
            <span>به‌روزرسانی از پنل مدیریت</span>
          </>
        }
      />

      <section className="industries-filters" aria-label="فیلتر صنایع">
        <div className="industries-filter-heading">
          <span className="industries-filter-icon" aria-hidden="true">
            ⌕
          </span>
          <div>
            <strong>جست‌وجوی ظرفیت‌ها</strong>
            <span>نام صنعت، محصول یا استان را جست‌وجو کنید</span>
          </div>
        </div>
        <form
          className="industries-filter-controls"
          onSubmit={(event) => {
            event.preventDefault()
            setSubmittedSearch(search.trim())
          }}
        >
          <label className="industries-search">
            <span>جست‌وجو</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="صنعت، محصول یا استان"
              autoComplete="off"
            />
          </label>
          <label>
            <span>استان</span>
            <select
              value={provinceSlug}
              onChange={(event) => setProvinceSlug(event.target.value)}
              disabled={provinces.isPending || provinces.isError}
              aria-label="استان"
            >
              <option value="">همهٔ استان‌ها</option>
              {publishedProvinces.map((province) => (
                <option key={province.id} value={province.slug}>
                  {province.name_fa}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>دسته‌بندی صنعت</span>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              aria-label="دسته‌بندی صنعت"
            >
              <option value="">همهٔ دسته‌ها</option>
              {(categories.data ?? []).map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <button className="industries-search-btn" type="submit">
            اعمال
          </button>
          {hasFilters && (
            <button
              className="industries-clear"
              type="button"
              onClick={() => {
                setProvinceSlug('')
                setCategory('')
                setSearch('')
                setSubmittedSearch('')
              }}
            >
              پاک‌کردن فیلترها
            </button>
          )}
        </form>
      </section>

      {industries.isPending ? (
        <IndustryCardSkeleton />
      ) : industries.isError ? (
        <div className="industries-state" role="alert">
          دریافت اطلاعات صنایع ممکن نشد.
          <button type="button" onClick={() => void industries.refetch()}>
            تلاش دوباره
          </button>
        </div>
      ) : pageItems.length ? (
        <section aria-label="صنایع منتشرشده">
          <div className="industries-results-heading">
            <div>
              <span className="industries-eyebrow">فرصت‌های صنعتی</span>
              <h2>صنایع ثبت‌شده</h2>
            </div>
            <span>
              {formatNumber(pageStart)} تا {formatNumber(pageEnd)} از {formatNumber(total)} مورد
            </span>
          </div>
          <div className="industries-grid">
            {pageItems.map((item) => (
              <article className="industry-card" key={item.id}>
                <IndustryImage
                  className="industry-card-image"
                  src={item.image}
                  alt={item.name_fa}
                  category={item.category}
                />
                <div className="industry-card-body">
                  <div className="industry-card-topline">
                    {hasText(item.category_display) && (
                      <span className="industry-category">{item.category_display}</span>
                    )}
                    {item.province_count > 0 && (
                      <span className="industry-province-count">
                        {formatNumber(item.province_count)} استان فعال
                      </span>
                    )}
                  </div>
                  <h2>
                    <Link to={`/industries/${item.slug}/`}>{item.name_fa}</Link>
                  </h2>
                  {hasText(item.name_en) && <span className="industry-name-en">{item.name_en}</span>}
                  {hasText(item.description) && (
                    <p className="industry-description">{item.description}</p>
                  )}
                  {item.provinces.length > 0 && (
                    <div className="industry-detail-group">
                      <strong>استان‌های فعال</strong>
                      <ul className="industry-tags">
                        {item.provinces.slice(0, 6).map((province) => (
                          <li key={province.province_slug}>
                            <Link to={`/provinces/${province.province_slug}/`}>
                              {province.province_name_fa}
                            </Link>
                            <ActivityLevelBadge
                              level={province.activity_level}
                              label={province.activity_level_display}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {item.products.length > 0 && (
                    <div className="industry-detail-group">
                      <strong>محصولات مرتبط</strong>
                      <ul className="industry-product-list compact">
                        {item.products.slice(0, 4).map((product) => (
                          <li key={product.id}>
                            <span>{product.name_fa}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <Link className="industry-card-cta" to={`/industries/${item.slug}/`}>
                    جزئیات صنعت
                    <span aria-hidden="true">←</span>
                  </Link>
                </div>
              </article>
            ))}
          </div>
          {total > PAGE_SIZE && (
            <nav className="industries-pagination" aria-label="صفحه‌بندی صنایع">
              <button
                type="button"
                disabled={offset <= 0}
                onClick={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))}
              >
                صفحهٔ قبل
              </button>
              <span>
                صفحهٔ {formatNumber(Math.floor(offset / PAGE_SIZE) + 1)} از{' '}
                {formatNumber(Math.max(1, Math.ceil(total / PAGE_SIZE)))}
              </span>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset((value) => value + PAGE_SIZE)}
              >
                صفحهٔ بعد
              </button>
            </nav>
          )}
        </section>
      ) : (
        <SectionEmpty
          title="نتیجه‌ای یافت نشد"
          body={
            hasFilters
              ? 'برای این فیلتر هنوز صنعت منتشرشده‌ای ثبت نشده است.'
              : 'هنوز صنعت منتشرشده‌ای در سامانه ثبت نشده است.'
          }
          action={<IndustryEmptyArt />}
        />
      )}
    </main>
  )
}
