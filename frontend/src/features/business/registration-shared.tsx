import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '@/features/auth/useAuth'
import { BusinessIcon } from './BusinessIcons'
import './transport-registration.css'

export const maxDocumentBytes = 5 * 1024 * 1024
export const maxImageBytes = 2 * 1024 * 1024

export type RegistrationField = {
  key: string
  label: string
  required?: boolean
  type?: string
  rows?: number
  hint?: string
}

export type RegistrationDocument = {
  id: string
  document_type: string
  review_status: string
  rejection_reason: string
  created_at: string
}

export type RegistrationCompletion = {
  percentage: number
  missing: string[]
  can_submit: boolean
}

export function normalizeDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632))
}

export function validImage(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return 'فقط تصویر JPEG، PNG یا WebP پذیرفته می‌شود.'
  if (!file.size || file.size > maxImageBytes) return 'حجم تصویر باید حداکثر ۲ مگابایت باشد.'
  return ''
}

export function validDocument(file: File) {
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return 'فقط فایل PDF، JPEG، PNG یا WebP پذیرفته می‌شود.'
  if (!file.size || file.size > maxDocumentBytes) return 'حجم مدرک باید حداکثر ۵ مگابایت باشد.'
  return ''
}

export function irCompanyNationalIdValid(value: string) {
  return /^\d{11}$/.test(value) && new Set(value).size > 1
}

export function irPersonalNationalIdValid(value: string) {
  if (!/^\d{10}$/.test(value) || new Set(value).size === 1) return false
  const checksum = Number(value[9])
  const total = [...value.slice(0, 9)].reduce(
    (sum, digit, index) => sum + Number(digit) * (10 - index),
    0,
  )
  const remainder = total % 11
  return remainder < 2 ? checksum === remainder : checksum === 11 - remainder
}

export function RegistrationFieldInput({
  id,
  field,
  value,
  error,
  onChange,
}: {
  id: string
  field: RegistrationField
  value: string
  error?: string
  onChange: (value: string) => void
}) {
  return (
    <label className="tr-field" htmlFor={id}>
      <span>
        {field.label}
        {field.required && <em aria-label="ضروری"> *</em>}
      </span>
      {field.rows ? (
        <textarea
          id={id}
          value={value}
          rows={field.rows}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
        />
      ) : (
        <input
          id={id}
          type={field.type || 'text'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          dir={
            field.type === 'email' ||
            field.type === 'url' ||
            field.type === 'tel' ||
            field.type === 'number'
              ? 'ltr'
              : undefined
          }
          aria-invalid={Boolean(error)}
        />
      )}
      {field.hint && <small>{field.hint}</small>}
      {error && (
        <small className="tr-error" role="alert">
          {error}
        </small>
      )}
    </label>
  )
}

export function RegistrationGate({ returnTo, title }: { returnTo: string; title: string }) {
  const location = useLocation()
  const auth = useAuth()
  if (auth.isPending) {
    return (
      <section className="tr-wizard" dir="rtl">
        <p className="tr-skeleton">در حال بررسی ورود…</p>
      </section>
    )
  }
  if (auth.data) return null
  return (
    <section className="tr-wizard" dir="rtl">
      <div className="tr-gate">
        <h1>{title}</h1>
        <p>برای ادامهٔ ثبت‌نام ابتدا وارد حساب کاربری شوید.</p>
        <Link
          className="tr-primary"
          to="/login"
          state={{ returnTo, backgroundLocation: location }}
        >
          ورود / ثبت‌نام
        </Link>
      </div>
    </section>
  )
}

export function RegistrationShell({
  title,
  kicker,
  steps,
  step,
  maxStep,
  percentage,
  saveStatus,
  onStep,
  children,
}: {
  title: string
  kicker: string
  steps: string[]
  step: number
  maxStep: number
  percentage: number
  saveStatus: string
  onStep: (value: number) => void
  children: ReactNode
}) {
  return (
    <section className="tr-wizard management-page" dir="rtl">
      <header className="tr-header management-page-header">
        <div>
          <span className="management-page-kicker">{kicker}</span>
          <h1>{title}</h1>
        </div>
        <Link className="tr-back" to="/business">
          <BusinessIcon name="arrow-left" />
          بازگشت به داشبورد
        </Link>
      </header>
      <div className="tr-layout">
        <aside className="tr-sidebar" aria-label="مراحل ثبت‌نام">
          <ol>
            {steps.map((label, index) => {
              const number = index + 1
              const allowed = number <= maxStep
              return (
                <li key={label}>
                  <button
                    type="button"
                    className={step === number ? 'active' : ''}
                    disabled={!allowed}
                    onClick={() => allowed && onStep(number)}
                  >
                    <b>{number}</b>
                    {label}
                  </button>
                </li>
              )
            })}
          </ol>
        </aside>
        <div className="tr-panel">
          <div className="tr-progress-head">
            <strong>
              مرحله {step} از {steps.length}
            </strong>
            <span className="tr-save-status">{saveStatus}</span>
          </div>
          <div className="tr-progress" aria-hidden="true">
            <span style={{ width: `${percentage}%` }} />
          </div>
          {children}
        </div>
      </div>
    </section>
  )
}

export function RegistrationStepHeader({
  kicker,
  title,
  description,
}: {
  kicker: string
  title: string
  description: string
}) {
  return (
    <div className="tr-panel-heading">
      <span>{kicker}</span>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  )
}

export function RegistrationConfirm({
  checked,
  error,
  onChange,
}: {
  checked: boolean
  error?: string
  onChange: (value: boolean) => void
}) {
  return (
    <label className="tr-choice">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      صحت اطلاعات را تأیید می‌کنم و شرایط استفاده از کارفنسا را می‌پذیرم.
      {error && (
        <small className="tr-error" role="alert">
          {error}
        </small>
      )}
    </label>
  )
}

export function RegistrationActions({
  step,
  lastStep,
  busy,
  canSubmit,
  locked,
  onBack,
  onSave,
  onNext,
  onSubmit,
}: {
  step: number
  lastStep: number
  busy: boolean
  canSubmit: boolean
  locked: boolean
  onBack: () => void
  onSave: () => void
  onNext: () => void
  onSubmit: () => void
}) {
  return (
    <div className="tr-actions">
      <button className="tr-secondary" type="button" onClick={onBack} disabled={step === 1 || busy}>
        مرحله قبل
      </button>
      <button className="tr-secondary" type="button" onClick={onSave} disabled={busy || locked}>
        ذخیره پیش‌نویس
      </button>
      {step < lastStep ? (
        <button className="tr-primary" type="button" onClick={onNext} disabled={busy || locked}>
          {step === lastStep - 1 ? 'بازبینی اطلاعات' : 'ذخیره و ادامه'}
        </button>
      ) : (
        <button
          className="tr-primary"
          type="button"
          onClick={onSubmit}
          disabled={busy || locked || !canSubmit}
        >
          ثبت نهایی و ارسال برای بررسی
        </button>
      )}
    </div>
  )
}
