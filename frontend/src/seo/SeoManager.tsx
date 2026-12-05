import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

type SeoMetadata = {
  title: string
  description: string
  canonical: string
  robots: string
  image: string
  ogType: 'website' | 'article'
  jsonLd: Record<string, unknown>
}

function meta(attribute: 'name' | 'property', key: string, content: string) {
  const selector = `meta[${attribute}="${key}"]`
  const existing = Array.from(document.head.querySelectorAll<HTMLMetaElement>(selector))
  const element = existing.shift() ?? document.createElement('meta')
  element.setAttribute(attribute, key)
  element.content = content
  if (!element.isConnected) document.head.append(element)
  for (const duplicate of existing) duplicate.remove()
}

export function applySeo(value: SeoMetadata) {
  document.title = value.title
  meta('name', 'description', value.description)
  meta('name', 'robots', value.robots)
  meta('property', 'og:title', value.title)
  meta('property', 'og:description', value.description)
  meta('property', 'og:url', value.canonical)
  meta('property', 'og:type', value.ogType)
  meta('property', 'og:locale', 'fa_IR')
  meta('name', 'twitter:card', value.image ? 'summary_large_image' : 'summary')
  if (value.image) {
    meta('property', 'og:image', value.image)
    meta('name', 'twitter:image', value.image)
  } else {
    document.head.querySelector('meta[property="og:image"]')?.remove()
    document.head.querySelector('meta[name="twitter:image"]')?.remove()
  }
  const canonicals = Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]'))
  if (value.canonical) {
    const canonical = canonicals.shift() ?? document.createElement('link')
    canonical.rel = 'canonical'
    canonical.href = value.canonical
    if (!canonical.isConnected) document.head.append(canonical)
  }
  for (const duplicate of canonicals) duplicate.remove()
  const scripts = Array.from(document.head.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]'))
  if (Object.keys(value.jsonLd).length) {
    const script = scripts.shift() ?? document.createElement('script')
    script.type = 'application/ld+json'
    script.id = 'seo-jsonld'
    script.textContent = JSON.stringify(value.jsonLd).replace(/</g, '\\u003c')
    if (!script.isConnected) document.head.append(script)
  }
  for (const duplicate of scripts) duplicate.remove()
}

export function SeoManager() {
  const location = useLocation()
  useEffect(() => {
    const controller = new AbortController()
    const path = location.pathname
    fetch(`/_seo/?path=${encodeURIComponent(path)}`, { signal: controller.signal, credentials: 'omit' })
      .then((response) => {
        if (!response.ok) throw new Error('SEO metadata unavailable')
        return response.json() as Promise<SeoMetadata>
      })
      .then((data) => {
        if (controller.signal.aborted) return
        if (location.search && /^(\/companies|\/individuals|\/transportation\/companies|\/industries|\/provinces|\/services\/listings|\/trade|\/analysis)$/.test(path)) {
          data.robots = 'noindex, follow'
        }
        applySeo(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) applySeo({
          title: 'صفحه پیدا نشد | کارفنسا', description: '', canonical: '',
          robots: 'noindex, nofollow', image: '', ogType: 'website', jsonLd: {},
        })
      })
    return () => controller.abort()
  }, [location.pathname, location.search])
  return null
}
