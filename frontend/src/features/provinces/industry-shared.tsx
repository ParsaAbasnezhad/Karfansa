import { useState, type ReactNode } from 'react'
import type { ActivityLevel } from './types'
import { IndustryCategoryIcon } from './IndustryArt'

export function ActivityLevelBadge({
  level,
  label,
}: {
  level: string
  label: string
}) {
  if (!level && !label) return null
  const tone = (level || '') as ActivityLevel
  return (
    <span className={`industry-activity is-${tone || 'unknown'}`}>
      <span className="industry-activity-dot" aria-hidden="true" />
      {label || 'ثبت نشده'}
    </span>
  )
}

export function IndustryImage({
  src,
  alt,
  category,
  className,
}: {
  src: string | null
  alt: string
  category?: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div className={`${className ?? ''} is-fallback`} aria-hidden={alt ? undefined : true}>
        <IndustryCategoryIcon category={category || undefined} />
        {alt ? <span className="sr-only">{alt}</span> : null}
      </div>
    )
  }
  return (
    <img
      className={className}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}

export function IndustryCardSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="industries-grid" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div className="industry-card industry-card-skel" key={index}>
          <div className="industry-card-image industry-skel-block" />
          <div className="industry-card-body">
            <span className="industry-skel-line is-short" />
            <span className="industry-skel-line is-title" />
            <span className="industry-skel-line" />
            <span className="industry-skel-line" />
            <span className="industry-skel-line is-action" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function hasText(value?: string | null) {
  return Boolean(value && value.trim())
}

export function capacityLabel(
  capacity: string | null | undefined,
  unit: string | null | undefined,
  formatNumber: (value: number) => string,
) {
  if (capacity === null || capacity === undefined || capacity === '') return null
  const numeric = Number(capacity)
  if (!Number.isFinite(numeric)) return null
  const unitText = hasText(unit) ? ` ${unit}` : ''
  return `${formatNumber(numeric)}${unitText}`
}

export function SectionEmpty({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className="industries-state industries-empty" role="status">
      <strong>{title}</strong>
      <p>{body}</p>
      {action}
    </div>
  )
}
