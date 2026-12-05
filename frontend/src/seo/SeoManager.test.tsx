import { beforeEach, describe, expect, it } from 'vitest'
import { applySeo } from './SeoManager'
import { setAnalyticsConsent, startAnalytics, trackPage, trackPublicEvent } from './analytics'

beforeEach(() => {
  document.head.innerHTML = ''
  localStorage.clear()
})

describe('page metadata', () => {
  const metadata = {
    title: 'شرکت آزمون | کارفنسا',
    description: 'معرفی شرکت آزمون',
    canonical: 'https://karfansa.ir/companies/test',
    robots: 'index, follow',
    image: '',
    ogType: 'website' as const,
    jsonLd: { '@context': 'https://schema.org', name: '<script>alert(1)</script>' },
  }

  it('updates one canonical, description, and JSON-LD node', () => {
    applySeo(metadata)
    applySeo(metadata)
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
    expect(document.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(1)
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(metadata.canonical)
    expect(document.head.querySelector('script[type="application/ld+json"]')?.textContent).toContain('\\u003cscript>')
    expect(document.head.querySelectorAll('script:not([type="application/ld+json"])')).toHaveLength(0)
  })

  it('removes canonical and schema for a private route', () => {
    applySeo(metadata)
    applySeo({ ...metadata, canonical: '', robots: 'noindex, nofollow', jsonLd: {} })
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull()
    expect(document.head.querySelector('script[type="application/ld+json"]')).toBeNull()
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow')
  })
})

it('does not load analytics or send events without a configured production ID', () => {
  setAnalyticsConsent(true)
  startAnalytics()
  trackPage('/search?private=email@example.com')
  trackPublicEvent('generate_lead')
  expect(document.head.querySelector('script[src*="googletagmanager.com"]')).toBeNull()
  expect(window.dataLayer).toBeUndefined()
})
