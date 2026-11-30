import { useEffect } from 'react'
import type { TransportCompanyDetail } from './types'

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  const selector = `meta[${attr}="${key}"]`
  let node = document.head.querySelector(selector) as HTMLMetaElement | null
  if (!node) {
    node = document.createElement('meta')
    node.setAttribute(attr, key)
    document.head.appendChild(node)
  }
  node.content = content
}

function upsertLink(rel: string, href: string) {
  let node = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null
  if (!node) {
    node = document.createElement('link')
    node.rel = rel
    document.head.appendChild(node)
  }
  node.href = href
}

function upsertJsonLd(id: string, data: Record<string, unknown> | null) {
  const existing = document.getElementById(id)
  if (!data) {
    existing?.remove()
    return
  }
  const script =
    (existing as HTMLScriptElement | null) ?? document.createElement('script')
  script.type = 'application/ld+json'
  script.id = id
  script.textContent = JSON.stringify(data)
  if (!existing) document.head.appendChild(script)
}

/** Dynamic title, description, canonical URL and verified public structured data. */
export function useCompanyPageMeta(item: TransportCompanyDetail | undefined) {
  useEffect(() => {
    const previousTitle = document.title
    if (!item) {
      document.title = 'پروفایل شرکت حمل‌ونقل | کارفنسا'
      upsertJsonLd('tx-company-jsonld', null)
      return () => {
        document.title = previousTitle
      }
    }

    const place = [item.province?.name_fa, item.city?.name_fa].filter(Boolean).join('، ')
    const description =
      item.description?.trim() ||
      `${item.name} — شرکت حمل‌ونقل${place ? ` در ${place}` : ''} در کارفنسا.`
    const clipped = description.length > 160 ? `${description.slice(0, 157)}…` : description
    const canonical = `${window.location.origin}/transportation/companies/${encodeURIComponent(item.slug)}`

    document.title = `${item.name} | کارفنسا`
    upsertMeta('name', 'description', clipped)
    upsertMeta('property', 'og:title', `${item.name} | کارفنسا`)
    upsertMeta('property', 'og:description', clipped)
    upsertMeta('property', 'og:type', 'profile')
    upsertMeta('property', 'og:url', canonical)
    if (item.logo || item.cover_image) {
      upsertMeta('property', 'og:image', new URL(item.cover_image || item.logo || '', window.location.origin).href)
    }
    upsertLink('canonical', canonical)

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: item.name,
      url: canonical,
      description: clipped,
    }
    if (item.english_name) jsonLd.alternateName = item.english_name
    if (item.logo) jsonLd.logo = new URL(item.logo, window.location.origin).href
    if (item.website) jsonLd.sameAs = [item.website]
    if (item.phone || item.email || item.address || place) {
      jsonLd.contactPoint = {
        '@type': 'ContactPoint',
        contactType: 'customer service',
        ...(item.phone ? { telephone: item.phone } : {}),
        ...(item.email ? { email: item.email } : {}),
        areaServed: 'IR',
        availableLanguage: ['fa', 'en'],
      }
    }
    if (item.address || place) {
      jsonLd.address = {
        '@type': 'PostalAddress',
        addressCountry: 'IR',
        ...(place ? { addressRegion: item.province?.name_fa, addressLocality: item.city?.name_fa } : {}),
        ...(item.address ? { streetAddress: item.address } : {}),
      }
    }
    upsertJsonLd('tx-company-jsonld', jsonLd)

    return () => {
      document.title = previousTitle
      upsertJsonLd('tx-company-jsonld', null)
    }
  }, [item])
}
