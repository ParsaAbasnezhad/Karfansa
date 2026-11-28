import { useState } from 'react'
import { transportCategoryIcon } from './icons'

/**
 * Company logo frame. Falls back to the existing transportation category icon
 * (never a fabricated image) when no logo is registered or the logo fails to load.
 */
export function TransportCompanyMark({
  logo,
  name,
  code,
  size = 'md',
}: {
  logo: string | null | undefined
  name: string
  code?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const [failed, setFailed] = useState(false)
  const showLogo = Boolean(logo) && !failed

  return (
    <span
      className={`tx-mark tx-mark--${size}${showLogo ? ' has-logo' : ' is-fallback'}`}
      aria-hidden="true"
    >
      {showLogo ? (
        <img
          src={logo ?? ''}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="tx-mark-fallback" title={name}>
          <img src={transportCategoryIcon(code || 'multimodal')} alt="" loading="lazy" decoding="async" />
        </span>
      )}
    </span>
  )
}
