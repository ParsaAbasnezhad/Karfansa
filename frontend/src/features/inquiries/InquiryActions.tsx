import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/features/auth/useAuth'
import { apiGet, type ApiError } from '@/lib/api-client'
import {
  CollaborationRequestDialog,
  hasSavedInquiryDraft,
  saveInquiryDraft,
  type InquiryTargetType,
} from './CollaborationRequestDialog'
import './inquiries.css'
import './collaboration-request.css'

type Contact = { owner_name: string; channels: { label: string; href: string }[] }

export function InquiryActions({ targetType, slug, title, ownerName, targetImage, showContactButton = true }: {
  targetType: InquiryTargetType
  slug: string
  title: string
  ownerName: string
  targetImage?: string | null
  showContactButton?: boolean
}) {
  const { data: user, isPending: authPending } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const storageKey = `karfansa-inquiry-draft:${targetType}:${slug}`
  const [openedTarget, setOpenedTarget] = useState<string | null>(null)
  const [dismissedDraft, setDismissedDraft] = useState<string | null>(null)
  const [contactOpen, setContactOpen] = useState(false)
  const [contact, setContact] = useState<Contact | null>(null)
  const [contactLoading, setContactLoading] = useState(false)
  const [contactError, setContactError] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)

  const open = Boolean(user && (openedTarget === storageKey ||
    (dismissedDraft !== storageKey && hasSavedInquiryDraft(storageKey))))

  function returnToLogin() {
    saveInquiryDraft(storageKey)
    setOpenedTarget(null)
    setDismissedDraft(storageKey)
    navigate('/login', {
      state: {
        backgroundLocation: location,
        returnTo: `${location.pathname}${location.search}${location.hash}`,
      },
    })
  }

  function begin() {
    if (authPending) return
    if (!user) {
      returnToLogin()
      return
    }
    setOpenedTarget(storageKey)
    setDismissedDraft(null)
  }

  function closeDialog() {
    setOpenedTarget(null)
    setDismissedDraft(storageKey)
  }

  async function showContact() {
    setContactOpen(true)
    setContactLoading(true)
    setContactError('')
    try {
      const data = await apiGet<Contact>(
        `/v1/inquiries/contact/${targetType}/${encodeURIComponent(slug)}`,
      )
      setContact(data)
    } catch (cause) {
      setContactError((cause as ApiError)?.message || 'اطلاعات تماس در دسترس نیست.')
    } finally {
      setContactLoading(false)
    }
  }

  return (
    <section className="iq-action-card" aria-label="راه‌های ارتباط با منتشرکننده" dir="rtl">
      <span className="iq-eyebrow">شروع یک همکاری تازه</span>
      <h2>گفت‌وگو را از همین‌جا آغاز کنید</h2>
      <p>درخواست خود را امن و مستقیم برای {ownerName} بفرستید و روند آن را در کارفنسا دنبال کنید.</p>
      <div className="iq-action-buttons">
        <button ref={triggerRef} type="button" className="iq-button is-primary" onClick={begin} disabled={authPending}>
          <span aria-hidden="true">↗</span> درخواست همکاری
        </button>
        {showContactButton && (
          <button type="button" className="iq-button is-outline" onClick={showContact}>
            ارتباط مستقیم
          </button>
        )}
      </div>
      {contactOpen && (
        <div className="iq-contact-panel">
          <div className="iq-inline-head"><strong>راه‌های ارتباط عمومی</strong><button type="button" onClick={() => setContactOpen(false)} aria-label="بستن راه‌های تماس">×</button></div>
          {contactLoading ? <p>در حال دریافت راه‌های تماس…</p> : contactError ? <p role="alert">{contactError}</p> : contact?.channels.length ? (
            <div className="iq-contact-links">{contact.channels.map((channel) => (
              <a key={channel.href} href={channel.href} target={channel.href.startsWith('https:') ? '_blank' : undefined} rel={channel.href.startsWith('https:') ? 'noopener noreferrer' : undefined}>
                {channel.label}<span aria-hidden="true">↗</span>
              </a>
            ))}</div>
          ) : <p>راه تماس عمومی برای این منتشرکننده ثبت نشده است.</p>}
        </div>
      )}
      {open && (
        <CollaborationRequestDialog
          key={storageKey}
          targetType={targetType}
          slug={slug}
          title={title}
          ownerName={ownerName}
          targetImage={targetImage}
          storageKey={storageKey}
          triggerRef={triggerRef}
          onClose={closeDialog}
          onLoginRequired={returnToLogin}
          onSubmitted={() => setOpenedTarget(storageKey)}
        />
      )}
    </section>
  )
}
