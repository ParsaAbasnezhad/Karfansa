import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { apiPost, ApiError } from '@/lib/api-client'
import { trackPublicEvent } from '@/seo/analytics'

export type InquiryTargetType = 'trade' | 'product' | 'service' | 'transport_company'
type Field = 'category' | 'subject' | 'message'
type Draft = Record<Field, string>
type FieldErrors = Partial<Record<Field, string>>

const emptyDraft: Draft = { category: 'partnership', subject: '', message: '' }
const categories = [
  ['purchase', 'خرید و سفارش'], ['partnership', 'همکاری تجاری'],
  ['investment', 'سرمایه‌گذاری'], ['supply', 'تأمین و عرضه'], ['other', 'سایر'],
] as const

function readDraft(key: string): Draft | null {
  try {
    const saved = sessionStorage.getItem(key)
    if (!saved) return null
    const value: unknown = JSON.parse(saved)
    if (!value || typeof value !== 'object') return null
    const draft = value as Partial<Draft>
    if (typeof draft.subject !== 'string' || typeof draft.message !== 'string' ||
        !categories.some(([category]) => category === draft.category)) return null
    return { category: draft.category!, subject: draft.subject, message: draft.message }
  } catch { return null }
}

export function hasSavedInquiryDraft(key: string): boolean {
  return Boolean(readDraft(key))
}

export function saveInquiryDraft(key: string, draft?: Draft) {
  try {
    if (draft || !readDraft(key)) sessionStorage.setItem(key, JSON.stringify(draft ?? emptyDraft))
  } catch { /* Draft restoration is optional when storage is unavailable. */ }
}

function clearInquiryDraft(key: string) {
  try { sessionStorage.removeItem(key) } catch { /* Storage may be unavailable. */ }
}

function validate(draft: Draft): FieldErrors {
  const errors: FieldErrors = {}
  if (!categories.some(([value]) => value === draft.category)) errors.category = 'نوع درخواست را انتخاب کنید.'
  const subjectLength = draft.subject.trim().length
  if (!subjectLength) errors.subject = 'موضوع درخواست الزامی است.'
  else if (subjectLength < 3) errors.subject = 'موضوع درخواست باید دست‌کم ۳ نویسه باشد.'
  else if (subjectLength > 180) errors.subject = 'موضوع درخواست نباید بیش از ۱۸۰ نویسه باشد.'
  const messageLength = draft.message.trim().length
  if (!messageLength) errors.message = 'توضیحات درخواست الزامی است.'
  else if (messageLength < 10) errors.message = 'توضیحات درخواست باید دست‌کم ۱۰ نویسه باشد.'
  else if (messageLength > 2000) errors.message = 'توضیحات درخواست نباید بیش از ۲۰۰۰ نویسه باشد.'
  return errors
}

function backendErrors(error: ApiError): FieldErrors {
  if (error.status !== 422) return {}
  const body = error.body as { detail?: unknown; error?: { details?: unknown } } | null
  const details = body?.error?.details ?? body?.detail
  const errors: FieldErrors = {}
  if (Array.isArray(details)) {
    for (const detail of details) {
      const path = (detail as { loc?: unknown }).loc
      const field = Array.isArray(path) && path.find((part) => part === 'category' || part === 'subject' || part === 'message') as Field | undefined
      if (field) errors[field] = `${field === 'subject' ? 'موضوع' : field === 'message' ? 'توضیحات' : 'نوع'} درخواست معتبر نیست. مقدار واردشده را بررسی کنید.`
    }
  } else if (details && typeof details === 'object') {
    for (const field of ['category', 'subject', 'message'] as const) {
      if (field in details) errors[field] = `${field === 'subject' ? 'موضوع' : field === 'message' ? 'توضیحات' : 'نوع'} درخواست معتبر نیست. مقدار واردشده را بررسی کنید.`
    }
  }
  return errors
}

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'))
}

export function CollaborationRequestDialog({ targetType, slug, title, ownerName, targetImage, storageKey, triggerRef, onClose, onLoginRequired, onSubmitted }: {
  targetType: InquiryTargetType
  slug: string
  title: string
  ownerName: string
  targetImage?: string | null
  storageKey: string
  triggerRef: RefObject<HTMLButtonElement>
  onClose: () => void
  onLoginRequired: () => void
  onSubmitted: () => void
}) {
  const id = useId().replaceAll(':', '')
  const [draft, setDraft] = useState<Draft>(() => readDraft(storageKey) ?? { ...emptyDraft })
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState('')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const busy = useRef(false)
  const clientKey = useRef<string | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const subjectRef = useRef<HTMLInputElement>(null)
  const categoryRef = useRef<HTMLSelectElement>(null)
  const messageRef = useRef<HTMLTextAreaElement>(null)
  const continueRef = useRef<HTMLButtonElement>(null)
  const previousConfirmClose = useRef(false)
  const closeRequestRef = useRef<() => void>(() => {})
  const confirmCloseRef = useRef(false)
  const closingRef = useRef(false)
  const skipFocusRestore = useRef(false)
  const dirty = Boolean(draft.subject.trim() || draft.message.trim() || draft.category !== emptyDraft.category)

  function close() {
    if (closingRef.current) return
    closingRef.current = true
    if (!dirty || sent) clearInquiryDraft(storageKey)
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) onClose()
    else {
      setLeaving(true)
      window.setTimeout(onClose, 160)
    }
  }

  function requestClose() {
    if (sending) return
    if (!sent && dirty) {
      setConfirmClose(true)
      return
    }
    close()
  }
  useLayoutEffect(() => {
    closeRequestRef.current = requestClose
    confirmCloseRef.current = confirmClose
  })

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const root = document.getElementById('root')
    const trigger = triggerRef.current
    const wasInert = root?.hasAttribute('inert') ?? false
    root?.setAttribute('inert', '')
    const visualViewport = window.visualViewport
    const syncViewport = () => {
      if (!visualViewport || !backdropRef.current) return
      backdropRef.current.style.setProperty('--iq-visual-height', `${visualViewport.height}px`)
      backdropRef.current.style.setProperty('--iq-visual-top', `${visualViewport.offsetTop}px`)
    }
    syncViewport()
    visualViewport?.addEventListener('resize', syncViewport)
    visualViewport?.addEventListener('scroll', syncViewport)
    subjectRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (confirmCloseRef.current) setConfirmClose(false)
        else closeRequestRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      const elements = focusableElements(dialogRef.current)
      if (!elements.length) return
      const first = elements[0]
      const last = elements[elements.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    const onFocus = (event: FocusEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(event.target as Node)) {
        (focusableElements(dialogRef.current)[0] ?? dialogRef.current).focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocus)
    return () => {
      document.body.style.overflow = previousOverflow
      if (!wasInert) root?.removeAttribute('inert')
      visualViewport?.removeEventListener('resize', syncViewport)
      visualViewport?.removeEventListener('scroll', syncViewport)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocus)
      if (!skipFocusRestore.current && trigger?.isConnected) trigger.focus()
    }
  // Mount and unmount own focus and scroll; the handler ref keeps current form state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (confirmClose) continueRef.current?.focus()
    else if (previousConfirmClose.current) subjectRef.current?.focus()
    previousConfirmClose.current = confirmClose
  }, [confirmClose])

  function update(field: Field, value: string) {
    const next = { ...draft, [field]: value }
    setDraft(next)
    setErrors((current) => ({ ...current, [field]: undefined }))
    setFormError('')
    clientKey.current = null
    saveInquiryDraft(storageKey, next)
  }

  function focusFirstError(next: FieldErrors) {
    const first = (['category', 'subject', 'message'] as const).find((field) => next[field])
    if (first === 'category') categoryRef.current?.focus()
    if (first === 'subject') subjectRef.current?.focus()
    if (first === 'message') messageRef.current?.focus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || sent) return
    const localErrors = validate(draft)
    setErrors(localErrors)
    setFormError('')
    if (Object.keys(localErrors).length) {
      focusFirstError(localErrors)
      return
    }
    busy.current = true
    setSending(true)
    clientKey.current ??= crypto.randomUUID()
    try {
      await apiPost('/v1/inquiries/', {
        target_type: targetType,
        target_slug: slug,
        category: draft.category,
        subject: draft.subject.trim(),
        message: draft.message.trim(),
        client_key: clientKey.current,
      })
        trackPublicEvent('generate_lead')
      onSubmitted()
      clearInquiryDraft(storageKey)
      setSent(true)
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        skipFocusRestore.current = true
        onLoginRequired()
      } else {
        const fieldErrors = cause instanceof ApiError ? backendErrors(cause) : {}
        setErrors(fieldErrors)
        setFormError(cause instanceof ApiError
          ? (cause.status === 422 ? 'اطلاعات درخواست معتبر نیست. موارد مشخص‌شده را بررسی کنید.' : cause.message)
          : 'ارتباط با سرویس برقرار نشد. اتصال خود را بررسی کنید و دوباره تلاش کنید.')
        if (Object.keys(fieldErrors).length) requestAnimationFrame(() => focusFirstError(fieldErrors))
      }
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  const transport = targetType === 'transport_company'
  const subjectPlaceholder = transport ? 'مثلاً درخواست حمل بار صنعتی از تهران به اصفهان' : 'مثلاً استعلام قیمت و خرید عمده محصول'
  const messagePlaceholder = transport
    ? 'نوع بار، مبدأ، مقصد و نیازهای حمل‌ونقل خود را توضیح دهید.'
    : 'مقدار موردنیاز، شرایط قیمت‌گذاری و هدف همکاری را توضیح دهید.'

  return createPortal(
    <div ref={backdropRef} className={`iq-dialog-backdrop${leaving ? ' is-leaving' : ''}`} onClick={(event) => { if (event.target === event.currentTarget) closeRequestRef.current() }}>
      <div ref={dialogRef} className="iq-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} dir="rtl" tabIndex={-1}>
        <header className="iq-dialog-header">
          <div>
            <span className="iq-dialog-kicker">کارفنسا · ارتباط تجاری</span>
            <h2 id={`${id}-title`}>ارسال درخواست همکاری</h2>
            <p id={`${id}-description`}>جزئیات درخواست خود را برای دریافت پاسخ از منتشرکننده بنویسید.</p>
          </div>
          <button type="button" className="iq-dialog-close" onClick={requestClose} aria-label="بستن فرم" disabled={sending}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </header>

        {sent ? (
          <div className="iq-dialog-success" role="status">
            <span className="iq-dialog-success-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="m5 12 4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
            <h3>درخواست همکاری شما با موفقیت ثبت شد.</h3>
            <p>وضعیت درخواست و پاسخ منتشرکننده را در بخش درخواست‌های من دنبال کنید.</p>
            <div className="iq-dialog-success-actions">
              <Link className="iq-dialog-primary" to="/account/inquiries?tab=submitted">مشاهده درخواست‌های من</Link>
              <button type="button" className="iq-dialog-secondary" onClick={close}>بازگشت به صفحه</button>
            </div>
          </div>
        ) : confirmClose ? (
          <div className="iq-dialog-confirm" role="alert">
            <span className="iq-dialog-confirm-icon" aria-hidden="true">!</span>
            <h3>فرم را ببندید؟</h3>
            <p>اطلاعات واردشده به‌صورت پیش‌نویس در همین مرورگر نگه داشته می‌شود و می‌توانید بعداً ادامه دهید.</p>
            <div className="iq-dialog-confirm-actions">
              <button ref={continueRef} type="button" className="iq-dialog-primary" onClick={() => setConfirmClose(false)}>ادامه ویرایش</button>
              <button type="button" className="iq-dialog-secondary" onClick={close}>بستن و نگه‌داشتن پیش‌نویس</button>
            </div>
          </div>
        ) : (
          <form className="iq-dialog-form" onSubmit={submit} noValidate>
            <div className="iq-dialog-scroll">
              <div className="iq-dialog-recipient">
                <div className="iq-dialog-recipient-mark" aria-hidden="true">
                  {targetImage && !imageFailed ? <img src={targetImage} alt="" onError={() => setImageFailed(true)} /> : <svg viewBox="0 0 24 24" fill="none"><path d={transport ? 'M3 7h11v10H3V7Zm11 3h4l3 3v4h-7v-7ZM6 17a2 2 0 1 0 4 0m7 0a2 2 0 1 0 4 0' : 'M5 4h14v16H5V4Zm3 4h8m-8 4h8m-8 4h5'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </div>
                <div className="iq-dialog-recipient-copy">
                  <span>{transport ? 'شرکت حمل‌ونقل' : 'درخواست برای'}</span>
                  <strong>{title}</strong>
                  <small>گیرنده: {ownerName}</small>
                </div>
              </div>

              <div className="iq-dialog-field">
                <label htmlFor={`${id}-category`}>نوع درخواست <span>الزامی</span></label>
                <select ref={categoryRef} id={`${id}-category`} value={draft.category} onChange={(event) => update('category', event.target.value)} aria-invalid={Boolean(errors.category)} aria-describedby={errors.category ? `${id}-category-error` : undefined}>
                  {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {errors.category && <p id={`${id}-category-error`} className="iq-dialog-field-error" role="alert">{errors.category}</p>}
              </div>

              <div className="iq-dialog-field">
                <label htmlFor={`${id}-subject`}>موضوع درخواست <span>الزامی</span></label>
                <input ref={subjectRef} id={`${id}-subject`} value={draft.subject} onChange={(event) => update('subject', event.target.value)} maxLength={180} placeholder={subjectPlaceholder} aria-invalid={Boolean(errors.subject)} aria-describedby={errors.subject ? `${id}-subject-error` : `${id}-subject-help`} />
                <small id={`${id}-subject-help`}>موضوعی کوتاه و روشن بنویسید.</small>
                {errors.subject && <p id={`${id}-subject-error`} className="iq-dialog-field-error" role="alert">{errors.subject}</p>}
              </div>

              <div className="iq-dialog-field">
                <label htmlFor={`${id}-message`}>توضیحات درخواست <span>الزامی</span></label>
                <textarea ref={messageRef} id={`${id}-message`} value={draft.message} onChange={(event) => update('message', event.target.value)} maxLength={2000} rows={5} placeholder={messagePlaceholder} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? `${id}-message-error` : `${id}-message-help`} />
                <small id={`${id}-message-help`}>جزئیات لازم برای پاسخ‌گویی دقیق‌تر را بنویسید.</small>
                {errors.message && <p id={`${id}-message-error`} className="iq-dialog-field-error" role="alert">{errors.message}</p>}
              </div>
              {formError && <p className="iq-dialog-submit-error" role="alert">{formError}</p>}
            </div>
            <footer className="iq-dialog-footer">
              <button type="button" className="iq-dialog-secondary" onClick={requestClose} disabled={sending}>انصراف</button>
              <button type="submit" className="iq-dialog-primary" disabled={sending} aria-busy={sending}>
                {sending && <span className="iq-dialog-spinner" aria-hidden="true" />}
                {sending ? 'در حال ارسال…' : 'ارسال درخواست همکاری'}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>,
    document.body,
  )
}
