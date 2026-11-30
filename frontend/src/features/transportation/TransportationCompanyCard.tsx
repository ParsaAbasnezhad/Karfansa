import { useState } from 'react'
import { Link } from 'react-router-dom'
import { VerifiedBadge } from '@/features/directory/shared'
import { Icon } from '@/features/home/icons'
import { formatNumber } from '@/lib/format'
import type { TransportCompanyCard as TransportCompany } from './types'
import { transportCategoryIcon } from './icons'
import './transportation.css'

function placeLabel(item: TransportCompany) {
  return [item.province?.name_fa, item.city?.name_fa]
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join('، ')
}

function companyServices(item: TransportCompany) {
  const labels: string[] = []
  if (item.tracking_available) labels.push('رهگیری محموله')
  if (item.insurance_available) labels.push('بیمه بار')
  if (item.customs_services) labels.push('خدمات گمرکی')
  return labels
}

function CompanyLogo({
  item,
  failed,
  onError,
}: {
  item: TransportCompany
  failed: string[]
  onError: (src: string) => void
}) {
  const logo = item.logo && !failed.includes(item.logo) ? item.logo : null
  return (
    <span className="tx-card-logo-overlay" aria-hidden="true">
      {logo ? (
        <img
          src={logo}
          alt=""
          width={52}
          height={52}
          loading="lazy"
          decoding="async"
          onError={() => onError(logo)}
        />
      ) : (
        <span className="tx-card-monogram">{item.name.trim().slice(0, 1) || 'ک'}</span>
      )}
    </span>
  )
}

function CompanyVisual({
  item,
  failed,
  onError,
}: {
  item: TransportCompany
  failed: string[]
  onError: (src: string) => void
}) {
  const cover = item.cover_image && !failed.includes(item.cover_image) ? item.cover_image : null
  return (
    <div className={`tx-card-visual${cover ? '' : ' is-fallback'}`}>
      {cover ? (
        <img
          className="tx-card-cover"
          src={cover}
          alt=""
          width={480}
          height={210}
          loading="lazy"
          decoding="async"
          onError={() => onError(cover)}
        />
      ) : (
        <>
          <span className="tx-card-route" aria-hidden="true" />
          <img
            className="tx-card-category-icon"
            src={transportCategoryIcon(item.transport_types[0]?.code ?? 'multimodal')}
            alt=""
            width={56}
            height={56}
            loading="lazy"
            decoding="async"
          />
        </>
      )}
    </div>
  )
}

export function TransportationCompanyCard({ item }: { item: TransportCompany }) {
  const [failed, setFailed] = useState<string[]>([])
  const onImageError = (src: string) =>
    setFailed((previous) => (previous.includes(src) ? previous : [...previous, src]))
  const place = placeLabel(item)
  const services = companyServices(item)
  const modes = item.transport_types ?? []

  return (
    <Link
      className="tx-card"
      to={`/transportation/companies/${encodeURIComponent(item.slug)}`}
      aria-label={`مشاهده شرکت ${item.name}`}
    >
      <div className="tx-card-identity">
        <CompanyLogo item={item} failed={failed} onError={onImageError} />
        <div className="tx-card-identity-copy">
          <div className="tx-card-title-row">
            <h2>{item.name}</h2>
            <VerifiedBadge show={item.is_verified} />
          </div>
          {place && (
            <span className="tx-card-location">
              <Icon name="pin" />
              {place}
            </span>
          )}
          {!place && item.english_name && (
            <span className="tx-card-english" dir="ltr">
              {item.english_name}
            </span>
          )}
        </div>
      </div>
      <CompanyVisual item={item} failed={failed} onError={onImageError} />
      <div className="tx-card-body">
        {modes.length > 0 && (
          <div className="tx-card-categories" aria-label="نوع حمل‌ونقل">
            {modes.slice(0, 2).map((mode) => (
              <span className="tx-card-category" key={mode.code}>
                {mode.name_fa}
              </span>
            ))}
            {modes.length > 2 && (
              <span
                className="tx-card-category tx-card-category-more"
                title={modes
                  .slice(2)
                  .map((mode) => mode.name_fa)
                  .join('، ')}
              >
                +{formatNumber(modes.length - 2)}
              </span>
            )}
          </div>
        )}
        {item.description && (
          <p className="tx-card-desc" title={item.description}>
            {item.description}
          </p>
        )}
        {services.length > 0 && (
          <div className="tx-card-services" aria-label="خدمات شرکت">
            <Icon name="shield-check" />
            <span>{services.slice(0, 2).join(' · ')}</span>
            {services.length > 2 && (
              <span className="tx-card-services-more" title={services.slice(2).join('، ')}>
                +{formatNumber(services.length - 2)}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="tx-card-foot">
        <span>مشاهده پروفایل</span>
        <Icon name="arrow-l" />
      </div>
    </Link>
  )
}
