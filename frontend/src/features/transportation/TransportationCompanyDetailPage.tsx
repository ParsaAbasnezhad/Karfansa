import { useMemo, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Icon } from '@/features/home/icons'
import { Breadcrumb, DirectoryEmpty, DirectoryError, VerifiedBadge } from '@/features/directory/shared'
import { ShareButton, joinPlace } from '@/features/directory/detail-shared'
import { ApiError, apiGet } from '@/lib/api-client'
import { InquiryActions } from '@/features/inquiries/InquiryActions'
import { TransportCompanyMark } from './TransportCompanyMark'
import { FleetGallery } from './FleetGallery'
import { emailHref, instagramHref, phoneHref, telegramHref, websiteHref } from './contact-links'
import { useCompanyPageMeta } from './useCompanyPageMeta'
import type { TransportCompanyDetail } from './types'
import './transportation-detail.css'

function whatsappHref(value?: string | null) {
  const digits = (value ?? '').replace(/[^\d+]/g, '')
  const normalized = digits.startsWith('+') ? digits.slice(1) : digits.replace(/\D/g, '')
  return normalized.length >= 8 && normalized.length <= 15 ? `https://wa.me/${normalized}` : null
}

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function ProfileSkeleton() {
  return (
    <div className="txd-skeleton" aria-hidden="true">
      <div className="txd-skeleton-identity">
        <span className="txd-skeleton-logo" />
        <div className="txd-skeleton-copy">
          <span className="txd-skeleton-line is-title" />
          <span className="txd-skeleton-line" />
          <span className="txd-skeleton-line is-short" />
        </div>
      </div>
      <div className="txd-skeleton-gallery" />
      <div className="txd-skeleton-layout">
        <div className="txd-skeleton-card" />
        <div className="txd-skeleton-card" />
      </div>
    </div>
  )
}

function DetailCard({ id, icon, title, children }: { id?: string; icon: string; title: string; children: ReactNode }) {
  return (
    <section className="txd-card" id={id} aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="txd-card-heading">
        <span className="txd-heading-icon"><Icon name={icon} /></span>
        <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
      </div>
      {children}
    </section>
  )
}

function ContactRow({ href, icon, label, value, external = false, ltr = false }: {
  href: string; icon: string; label: string; value: string; external?: boolean; ltr?: boolean
}) {
  return (
    <a className="txd-contact-row" href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      <span className="txd-contact-icon"><Icon name={icon} /></span>
      <span className="txd-contact-text"><small>{label}</small><strong dir={ltr ? 'ltr' : undefined}>{value}</strong></span>
      <Icon className="txd-contact-arrow" name={external ? 'external-link' : 'arrow-l'} />
    </a>
  )
}

const modeIcons: Record<string, string> = {
  road: 'truck', sea: 'ship', maritime: 'ship', air: 'send', rail: 'train',
  multimodal: 'route', warehouse: 'box', international: 'globe', customs: 'building', urban: 'truck',
}

export function TransportationCompanyDetailPage() {
  const { slug = '' } = useParams()
  const company = useQuery({
    queryKey: ['transport-company', slug],
    queryFn: ({ signal }) => apiGet<TransportCompanyDetail>(`/v1/transport-companies/${encodeURIComponent(slug)}/`, undefined, signal),
    enabled: Boolean(slug),
    retry: false,
  })
  const item = company.data
  useCompanyPageMeta(item)
  const place = useMemo(() => item ? joinPlace(item.province?.name_fa, item.city?.name_fa) : '', [item])

  if (company.isLoading) {
    return <section className="kd-page tx-detail txd-page" dir="rtl"><ProfileSkeleton /></section>
  }

  if (company.isError || !item) {
    const notFound = company.error instanceof ApiError && company.error.status === 404
    return (
      <section className="kd-page tx-detail txd-page" dir="rtl">
        <Breadcrumb items={[{ label: 'شرکت‌های حمل‌ونقل', to: '/transportation/companies' }, { label: 'پروفایل شرکت' }]} />
        <div className="txd-state">
          {notFound ? (
            <DirectoryEmpty
              title="شرکت حمل‌ونقل پیدا نشد"
              body="این پروفایل در فهرست عمومی وجود ندارد یا دیگر فعال نیست."
              action={<Link className="dir-button" to="/transportation/companies">بازگشت به شرکت‌ها</Link>}
            />
          ) : (
            <DirectoryError
              title="بارگذاری پروفایل انجام نشد"
              message={company.error instanceof ApiError ? company.error.message : 'ارتباط با سرور برقرار نشد.'}
              onRetry={() => void company.refetch()}
            />
          )}
        </div>
      </section>
    )
  }

  const phone = phoneHref(item.phone)
  const mobile = phoneHref(item.mobile)
  const email = emailHref(item.email)
  const website = websiteHref(item.website)
  const telegram = telegramHref(item.telegram)
  const instagram = instagramHref(item.instagram)
  const whatsapp = whatsappHref(item.whatsapp)
  const websiteLabel = website?.replace(/^https?:\/\//, '').replace(/\/$/, '') || ''
  const hasDirectContact = Boolean(phone || mobile || email || website || telegram || instagram || whatsapp)
  const directHref = phone || mobile || email || whatsapp || telegram || website || instagram
  const directExternal = Boolean(directHref?.startsWith('https:'))
  const directLabel = phone || mobile ? 'تماس با شرکت' : email ? 'ارسال ایمیل' : whatsapp ? 'گفت‌وگو در واتساپ' : telegram ? 'گفت‌وگو در تلگرام' : website ? 'وب‌سایت شرکت' : 'اینستاگرام شرکت'
  const hasCoverage = Boolean(item.service_provinces.length || item.origin_countries.length || item.destination_countries.length)
  const hasFleet = Boolean(item.fleet_capacity || item.vehicle_types.length)
  const intro = item.description?.trim().slice(0, 195)
  const introTruncated = Boolean(item.description?.trim() && item.description.trim().length > 195)
  const services = [
    ...item.transport_types.map(mode => ({ key: mode.code, name: mode.name_fa, icon: modeIcons[mode.code] || 'box' })),
    ...(item.tracking_available ? [{ key: 'tracking', name: 'رهگیری محموله', icon: 'route' }] : []),
    ...(item.insurance_available ? [{ key: 'insurance', name: 'بیمه بار', icon: 'shield-check' }] : []),
    ...(item.customs_services ? [{ key: 'customs', name: 'خدمات گمرکی', icon: 'building' }] : []),
  ]
  const galleryImages = item.cover_image && !(item.gallery_images ?? []).some(image => image.image === item.cover_image)
    ? [{ id: `cover-${item.id}`, image: item.cover_image, alt_text: item.name, sort_order: -1 }, ...(item.gallery_images ?? [])]
    : item.gallery_images ?? []

  return (
    <section className="kd-page tx-detail txd-page" dir="rtl">
      <Breadcrumb items={[
        { label: 'کارفنسا', to: '/' },
        { label: 'شرکت‌های حمل‌ونقل', to: '/transportation/companies' },
        { label: item.name },
      ]} />

      <header className="txd-identity">
        <div className="txd-identity-main">
          <div className="txd-identity-top">
            <div className="txd-logo">
              <TransportCompanyMark logo={item.logo} name={item.name} code={item.transport_types[0]?.code} size="lg" />
            </div>
            <div className="txd-identity-title">
              <span className="txd-eyebrow">پروفایل شرکت حمل‌ونقل</span>
              <div className="txd-name-row"><h1>{item.name}</h1><VerifiedBadge show={item.is_verified} /></div>
              {item.english_name && <span className="txd-english" dir="ltr">{item.english_name}</span>}
            </div>
          </div>
          <div className="txd-meta">
            {place && <span className="txd-location"><Icon name="pin" />{place}</span>}
            {item.transport_types.map(mode => <span className="txd-mode" key={mode.code}>{mode.name_fa}</span>)}
          </div>
          {intro && <p className="txd-intro">{intro}{introTruncated ? '…' : ''}</p>}
        </div>
        <div className="txd-identity-actions">
          <div className="txd-action-mark" aria-hidden="true"><span /><span /><span /></div>
          <span className="txd-action-label">ارتباط تجاری</span>
          <strong>یک مسیر تازه برای همکاری</strong>
          <div className="txd-action-buttons">
            {item.inquiry_available ? (
              <button className="txd-button txd-button-primary" type="button" onClick={() => scrollToSection('collaboration')}>
                درخواست همکاری <Icon name="arrow-l" />
              </button>
            ) : directHref ? (
              <a className="txd-button txd-button-primary" href={directHref} {...(directExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                {directLabel} <Icon name={directExternal ? 'external-link' : 'arrow-l'} />
              </a>
            ) : null}
            {hasDirectContact && (
              <button className="txd-button txd-button-secondary" type="button" onClick={() => scrollToSection('contact')}>
                اطلاعات تماس
              </button>
            )}
          </div>
          <ShareButton title={item.name} />
        </div>
      </header>

      {galleryImages.length > 0 && (
        <section className="txd-gallery-section" aria-label="تصاویر شرکت">
          <div className="txd-gallery-heading"><span className="txd-gallery-rule" /><h2>تصاویر شرکت</h2><span>{galleryImages.length} تصویر</span></div>
          <FleetGallery images={galleryImages} />
        </section>
      )}

      <div className="txd-layout">
        <div className="txd-main">
          <DetailCard id="about" icon="building" title="درباره شرکت">
            {item.description?.trim() ? <p className="txd-prose">{item.description}</p> : <p className="txd-muted">توضیحی برای این شرکت ثبت نشده است.</p>}
          </DetailCard>

          {services.length > 0 && (
            <DetailCard id="services" icon="route" title="خدمات حمل‌ونقل">
              <div className="txd-service-grid">
                {services.map(service => (
                  <div className="txd-service" key={service.key}>
                    <span className="txd-service-icon"><Icon name={service.icon} /></span>
                    <strong>{service.name}</strong>
                  </div>
                ))}
              </div>
            </DetailCard>
          )}

          {hasFleet && (
            <DetailCard id="fleet" icon="truck" title="ناوگان و تجهیزات">
              <div className="txd-fleet-grid">
                {item.fleet_capacity && <div className="txd-fleet-tile"><small>ظرفیت ناوگان</small><strong>{item.fleet_capacity}</strong></div>}
                {item.vehicle_types.length > 0 && (
                  <div className="txd-fleet-tile"><small>انواع وسیله نقلیه</small><div className="txd-tile-tags">{item.vehicle_types.map(vehicle => <span key={vehicle.slug}>{vehicle.name_fa}</span>)}</div></div>
                )}
              </div>
            </DetailCard>
          )}

          {hasCoverage && (
            <DetailCard id="coverage" icon="globe" title="محدوده فعالیت">
              <div className="txd-coverage-grid">
                {item.service_provinces.length > 0 && <div className="txd-coverage-tile"><span className="txd-coverage-icon"><Icon name="pin" /></span><div><h3>استان‌های تحت پوشش</h3><p>{item.service_provinces.map(province => province.name_fa).join('، ')}</p></div></div>}
                {item.origin_countries.length > 0 && <div className="txd-coverage-tile"><span className="txd-coverage-icon"><Icon name="arrow-up" /></span><div><h3>کشورهای مبدأ</h3><p>{item.origin_countries.map(country => country.name_fa).join('، ')}</p></div></div>}
                {item.destination_countries.length > 0 && <div className="txd-coverage-tile"><span className="txd-coverage-icon"><Icon name="pin" /></span><div><h3>کشورهای مقصد</h3><p>{item.destination_countries.map(country => country.name_fa).join('، ')}</p></div></div>}
              </div>
            </DetailCard>
          )}
        </div>

        <aside className="txd-sidebar">
          <section className="txd-contact txd-card" id="contact" aria-labelledby="contact-title">
            <div className="txd-card-heading"><span className="txd-heading-icon"><Icon name="phone" /></span><h2 id="contact-title">اطلاعات تماس</h2></div>
            {hasDirectContact ? (
              <div className="txd-contact-list">
                {phone && <ContactRow href={phone} icon="phone" label="تلفن شرکت" value={item.phone} ltr />}
                {mobile && <ContactRow href={mobile} icon="phone" label="تلفن همراه" value={item.mobile} ltr />}
                {email && <ContactRow href={email} icon="mail" label="ایمیل" value={item.email} ltr />}
                {website && <ContactRow href={website} icon="globe" label="وب‌سایت" value={websiteLabel} ltr external />}
                {whatsapp && <ContactRow href={whatsapp} icon="whatsapp" label="واتساپ" value={item.whatsapp} ltr external />}
                {telegram && <ContactRow href={telegram} icon="send" label="تلگرام" value={item.telegram} external />}
                {instagram && <ContactRow href={instagram} icon="instagram" label="اینستاگرام" value={item.instagram} external />}
              </div>
            ) : <p className="txd-muted">راه تماس عمومی برای این شرکت ثبت نشده است.</p>}
            {(item.address || place || item.english_name) && (
              <div className="txd-business-info">
                <h3>اطلاعات عمومی</h3>
                {place && <div><small>موقعیت</small><span>{place}</span></div>}
                {item.address && <div><small>نشانی</small><span>{item.address}</span></div>}
                {item.english_name && <div><small>نام انگلیسی</small><span dir="ltr">{item.english_name}</span></div>}
              </div>
            )}
          </section>

          {(item.inquiry_available || directHref) && (
            <section className="txd-collaboration" id="collaboration" aria-labelledby="collaboration-title">
              <span className="txd-collaboration-icon"><Icon name="send" /></span>
              <h2 id="collaboration-title">همکاری با این شرکت</h2>
              <p>{item.inquiry_available ? 'برای گفت‌وگو درباره ظرفیت‌ها و خدمات حمل‌ونقل، درخواست خود را با این شرکت مطرح کنید.' : 'برای پیگیری همکاری، از راه ارتباطی عمومی ثبت‌شده شرکت استفاده کنید.'}</p>
              {item.inquiry_available ? (
                <InquiryActions targetType="transport_company" slug={item.slug} title={item.name} ownerName={item.name} targetImage={item.logo} showContactButton={false} />
              ) : directHref ? (
                <a className="txd-button txd-collaboration-link" href={directHref} {...(directExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  {directLabel} <Icon name={directExternal ? 'external-link' : 'arrow-l'} />
                </a>
              ) : null}
            </section>
          )}
        </aside>
      </div>
    </section>
  )
}
