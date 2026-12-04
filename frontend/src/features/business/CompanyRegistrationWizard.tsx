import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useIranProvinces, useProvinceCities } from '@/features/account/geography'
import { useAuth } from '@/features/auth/useAuth'
import {
  ApiError,
  apiGet,
  apiPatch,
  apiPost,
  apiSendFormWithProgress,
} from '@/lib/api-client'
import { BusinessIcon } from './BusinessIcons'
import {
  RegistrationActions,
  RegistrationConfirm,
  RegistrationFieldInput,
  RegistrationGate,
  RegistrationShell,
  RegistrationStepHeader,
  irCompanyNationalIdValid,
  irPersonalNationalIdValid,
  normalizeDigits,
  validDocument,
  validImage,
  type RegistrationCompletion,
  type RegistrationDocument,
  type RegistrationField,
} from './registration-shared'

type Country = { id: number; name_fa: string; iso2: string }
type IndustryOption = {
  id: number
  slug: string
  name_fa: string
  category: string
  products: Array<{ id: number; slug: string; name_fa: string }>
}
type CompanyForm = {
  name: string
  english_name: string
  legal_entity_type: string
  organization_type: string
  national_id: string
  registration_number: string
  establishment_year: string
  description: string
  representative_first_name: string
  representative_last_name: string
  representative_identity_number: string
  representative_phone: string
  representative_position: string
  representative_relationship: string
  industry_id: number | null
  products_services: string
  activity_license_number: string
  country_id: number | null
  province_id: number | null
  city_id: number | null
  address: string
  postal_code: string
  phone: string
  mobile: string
  email: string
  website: string
}
type CompanyRecord = Omit<CompanyForm, 'establishment_year'> & {
  id: string
  establishment_year: number | null
  verification_status: string
  rejection_reason: string
  role: string | null
}

const steps = [
  'اطلاعات حقوقی شرکت',
  'اطلاعات نماینده قانونی',
  'زمینه فعالیت شرکت',
  'اطلاعات تماس و موقعیت',
  'مدارک و مستندات',
  'بازبینی و ثبت نهایی',
]
const legalTypes = [
  'سهامی خاص',
  'سهامی عام',
  'با مسئولیت محدود',
  'تضامنی',
  'تعاونی',
  'مؤسسه غیرتجاری',
  'سایر',
]
const organizationTypes = [
  ['manufacturer', 'تولیدی'],
  ['trading', 'بازرگانی'],
  ['supplier', 'تأمین‌کننده'],
  ['exporter', 'صادرکننده'],
  ['importer', 'واردکننده'],
  ['other', 'سایر'],
]
const emptyForm: CompanyForm = {
  name: '',
  english_name: '',
  legal_entity_type: '',
  organization_type: 'trading',
  national_id: '',
  registration_number: '',
  establishment_year: '',
  description: '',
  representative_first_name: '',
  representative_last_name: '',
  representative_identity_number: '',
  representative_phone: '',
  representative_position: '',
  representative_relationship: '',
  industry_id: null,
  products_services: '',
  activity_license_number: '',
  country_id: null,
  province_id: null,
  city_id: null,
  address: '',
  postal_code: '',
  phone: '',
  mobile: '',
  email: '',
  website: '',
}

const legalFields: RegistrationField[] = [
  { key: 'name', label: 'نام رسمی شرکت', required: true },
  { key: 'english_name', label: 'نام انگلیسی شرکت' },
  { key: 'national_id', label: 'شناسه ملی شرکت', required: true },
  { key: 'registration_number', label: 'شماره ثبت', required: true },
  { key: 'establishment_year', label: 'سال تأسیس (میلادی)', required: true, type: 'number' },
  { key: 'description', label: 'معرفی شرکت', required: true, rows: 4 },
]
const representativeFields: RegistrationField[] = [
  { key: 'representative_first_name', label: 'نام', required: true },
  { key: 'representative_last_name', label: 'نام خانوادگی', required: true },
  { key: 'representative_identity_number', label: 'کد ملی یا مدرک هویتی', required: true },
  { key: 'representative_phone', label: 'موبایل تأییدشده', required: true, type: 'tel' },
  { key: 'representative_position', label: 'سمت در شرکت', required: true },
]
const contactFields: RegistrationField[] = [
  { key: 'address', label: 'نشانی کامل محل فعالیت', required: true, rows: 3 },
  { key: 'postal_code', label: 'کد پستی', required: true },
  { key: 'phone', label: 'تلفن شرکت', required: true, type: 'tel' },
  { key: 'mobile', label: 'موبایل شرکت', type: 'tel' },
  { key: 'email', label: 'ایمیل رسمی شرکت', required: true, type: 'email' },
  { key: 'website', label: 'وب‌سایت', type: 'url' },
]
const labels: Record<string, string> = {
  name: 'نام رسمی شرکت',
  legal_entity_type: 'نوع حقوقی شرکت',
  national_id: 'شناسه ملی',
  registration_number: 'شماره ثبت',
  description: 'معرفی شرکت',
  established_at: 'سال تأسیس',
  representative_first_name: 'نام نماینده',
  representative_last_name: 'نام خانوادگی نماینده',
  representative_identity_number: 'کد ملی نماینده',
  representative_phone: 'موبایل نماینده',
  representative_position: 'سمت نماینده',
  representative_relationship: 'نسبت با شرکت',
  industry_id: 'صنعت',
  products_services: 'محصولات و خدمات',
  organization_type: 'نوع فعالیت',
  country_id: 'کشور',
  province_id: 'استان',
  city_id: 'شهر',
  address: 'نشانی',
  postal_code: 'کد پستی',
  phone: 'تلفن شرکت',
  document_registration: 'گواهی ثبت شرکت',
  document_identity: 'مدرک هویتی نماینده',
  document_representative: 'معرفی‌نامه نماینده',
  document_activity_license: 'مجوز فعالیت',
}

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.'
}

export function CompanyRegistrationWizard() {
  const auth = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState<CompanyForm>(emptyForm)
  const [orgId, setOrgId] = useState('')
  const orgIdRef = useRef('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [saveStatus, setSaveStatus] = useState('آماده ذخیره')
  const [progress, setProgress] = useState<Record<string, number>>({})
  const [status, setStatus] = useState('draft')
  const [rejectionReason, setRejectionReason] = useState('')
  const [draftLoaded, setDraftLoaded] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const dirty = useRef(false)
  const hydrated = useRef(false)
  const saving = useRef<Promise<string> | null>(null)
  const submitting = useRef(false)
  const latestForm = useRef(form)
  latestForm.current = form

  const countries = useQuery({
    queryKey: ['geo-countries'],
    queryFn: ({ signal }) => apiGet<Country[]>('/v1/geography/countries/', undefined, signal),
  })
  const industries = useQuery({
    queryKey: ['industry-profiles-catalog'],
    queryFn: ({ signal }) =>
      apiGet<{ items: IndustryOption[] }>(
        '/v1/geography/industry-profiles/',
        { limit: 100, offset: 0 },
        signal,
      ),
  })
  const iran = countries.data?.find((item) => item.iso2 === 'IR')
  const countryId = form.country_id || iran?.id || null
  const provinces = useIranProvinces()
  const cities = useProvinceCities(form.province_id ? String(form.province_id) : '')
  const companies = useQuery({
    queryKey: ['my-companies'],
    enabled: Boolean(auth.data),
    queryFn: ({ signal }) =>
      apiGet<CompanyRecord[]>('/v1/business/organizations', undefined, signal),
  })
  const documents = useQuery({
    queryKey: ['company-docs', orgId],
    enabled: Boolean(orgId),
    queryFn: ({ signal }) =>
      apiGet<RegistrationDocument[]>(
        '/v1/business/documents',
        { kind: 'organization', identity_id: orgId },
        signal,
      ),
  })
  const completion = useQuery({
    queryKey: ['company-completion', orgId],
    enabled: Boolean(orgId),
    queryFn: ({ signal }) =>
      apiGet<RegistrationCompletion>(
        `/v1/business/organizations/${orgId}/completion`,
        undefined,
        signal,
      ),
  })

  const resumable = (companies.data ?? []).filter((item) =>
    item.role === 'owner' && item.organization_type !== 'transportation' &&
    ['draft', 'rejected', 'needs_correction', 'incomplete'].includes(item.verification_status),
  )

  function restoreDraft(existing: CompanyRecord) {
    hydrated.current = true
    orgIdRef.current = existing.id
    setOrgId(existing.id)
    setStatus(existing.verification_status)
    setRejectionReason(existing.rejection_reason || '')
    setForm({ ...emptyForm, ...existing, establishment_year: String(existing.establishment_year || '') })
    setSaveStatus('پیش‌نویس بازیابی شد')
    setDraftLoaded(true)
  }

  useEffect(() => {
    if (hydrated.current || !companies.data) return
    const requestedId = params.get('draft')
    const existing = requestedId
      ? resumable.find((item) => item.id === requestedId)
      : resumable.length === 1 ? resumable[0] : undefined
    if (existing) restoreDraft(existing)
    else {
      hydrated.current = true
      setDraftLoaded(true)
      if (requestedId) setMessage('پیش‌نویس موردنظر در دسترس نیست. یک ثبت‌نام تازه آغاز کنید.')
    }
  // The initial server response determines draft selection; later form edits must remain untouched.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies.data])

  useEffect(() => {
    if (!auth.data) return
    setForm((current) => ({
      ...current,
      representative_first_name: current.representative_first_name || auth.data.first_name || '',
      representative_last_name: current.representative_last_name || auth.data.last_name || '',
      representative_phone: current.representative_phone || auth.data.phone || '',
      country_id: current.country_id || iran?.id || null,
    }))
  }, [auth.data, iran?.id])

  useEffect(() => {
    const warnUnsaved = (event: BeforeUnloadEvent) => {
      if (!dirty.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnUnsaved)
    return () => window.removeEventListener('beforeunload', warnUnsaved)
  }, [])


  const requiredDocs = useMemo(() => {
    const items = [
      { type: 'registration', label: 'گواهی ثبت شرکت' },
      { type: 'identity', label: 'مدرک هویتی نماینده' },
    ]
    if (form.representative_relationship === 'authorized_representative') {
      items.push({ type: 'representative', label: 'معرفی‌نامه نماینده' })
    }
    if (form.activity_license_number.trim()) {
      items.push({ type: 'activity_license', label: 'مجوز فعالیت' })
    }
    return items
  }, [form.activity_license_number, form.representative_relationship])

  function errorsForStep(current: number) {
    const next: Record<string, string> = {}
    const need = (key: keyof CompanyForm, label: string) => {
      if (!String(form[key] ?? '').trim()) next[key] = `${label} ضروری است.`
    }
    if (current === 1) {
      need('name', 'نام رسمی')
      need('legal_entity_type', 'نوع حقوقی')
      need('national_id', 'شناسه ملی')
      need('registration_number', 'شماره ثبت')
      need('establishment_year', 'سال تأسیس')
      need('description', 'معرفی شرکت')
      const nationalId = normalizeDigits(form.national_id)
      if (nationalId && !irCompanyNationalIdValid(nationalId))
        next.national_id = 'شناسه ملی شرکت باید ۱۱ رقم معتبر باشد.'
      if (form.name.trim() && form.name.trim().length < 2)
        next.name = 'نام رسمی باید دست‌کم ۲ نویسه باشد.'
      if (form.registration_number && !/^[A-Za-z0-9/-]{1,30}$/.test(normalizeDigits(form.registration_number)))
        next.registration_number = 'شماره ثبت معتبر نیست.'
      const year = Number(normalizeDigits(form.establishment_year))
      if (form.establishment_year && (!Number.isInteger(year) || year < 1200 || year > 2100))
        next.establishment_year = 'سال تأسیس معتبر نیست.'
    }
    if (current === 2) {
      representativeFields.forEach((field) =>
        need(field.key as keyof CompanyForm, field.label),
      )
      need('representative_relationship', 'نسبت با شرکت')
      const identity = normalizeDigits(form.representative_identity_number)
      if (identity && !irPersonalNationalIdValid(identity))
        next.representative_identity_number = 'کد ملی نماینده معتبر نیست.'
      if (
        !auth.data?.phone ||
        normalizeDigits(form.representative_phone).replace(/\D/g, '') !==
          normalizeDigits(auth.data.phone).replace(/\D/g, '')
      ) {
        next.representative_phone = 'موبایل باید همان شماره تأییدشده حساب باشد.'
      }
    }
    if (current === 3) {
      if (!form.industry_id) next.industry_id = 'صنعت را انتخاب کنید.'
      need('products_services', 'محصولات و خدمات')
      need('organization_type', 'نوع فعالیت')
    }
    if (current === 4) {
      if (!form.province_id) next.province_id = 'استان ضروری است.'
      if (!form.city_id) next.city_id = 'شهر ضروری است.'
      need('address', 'نشانی')
      need('postal_code', 'کد پستی')
      need('phone', 'تلفن شرکت')
      need('email', 'ایمیل رسمی شرکت')
      if (!countryId) next.country_id = 'کشور در حال بارگذاری است. چند لحظه بعد تلاش کنید.'
      if (form.postal_code && !/^\d{10}$/.test(normalizeDigits(form.postal_code)))
        next.postal_code = 'کد پستی باید ۱۰ رقم باشد.'
      if (form.phone && !/^\+?[0-9\s()-]{8,20}$/.test(normalizeDigits(form.phone)))
        next.phone = 'شماره تلفن معتبر نیست.'
      if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
        next.email = 'ایمیل معتبر نیست.'
    }
    if (current === 5) {
      for (const item of requiredDocs) {
        if (!(documents.data ?? []).some((row) => row.document_type === item.type && row.review_status !== 'rejected'))
          next[`document_${item.type}`] = `${item.label} را بارگذاری کنید.`
      }
    }
    return next
  }

  function validateStep(current: number) {
    const next = errorsForStep(current)
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const maxStep = (() => {
    for (let index = 1; index <= 5; index += 1) {
      if (Object.keys(errorsForStep(index)).length) return index
    }
    return 6
  })()
  const requestedStep = Number(params.get('step') || '1')
  const step = Math.min(maxStep, Number.isInteger(requestedStep) ? Math.max(1, requestedStep) : 1)

  useEffect(() => {
    if (!draftLoaded || companies.isPending || (orgId && documents.isPending)) return
    if (requestedStep !== step) setParams((current) => {
      const next = new URLSearchParams(current)
      next.set('step', String(step))
      return next
    }, { replace: true })
  }, [companies.isPending, documents.isPending, draftLoaded, orgId, requestedStep, setParams, step])

  async function persistDraft() {
    const snapshot = latestForm.current
    setBusy(true)
    setSaveStatus('در حال ذخیره…')
    const payload = {
      ...snapshot,
      national_id: normalizeDigits(snapshot.national_id),
      registration_number: normalizeDigits(snapshot.registration_number),
      representative_identity_number: normalizeDigits(snapshot.representative_identity_number),
      representative_phone: normalizeDigits(snapshot.representative_phone),
      postal_code: normalizeDigits(snapshot.postal_code),
      phone: normalizeDigits(snapshot.phone),
      mobile: normalizeDigits(snapshot.mobile),
      establishment_year: snapshot.establishment_year
        ? Number(normalizeDigits(snapshot.establishment_year))
        : null,
      country_id: countryId,
    }
    try {
      let id = orgIdRef.current
      if (!id) {
        if (snapshot.name.trim().length < 2) {
          setErrors((current) => ({ ...current, name: 'نام رسمی باید دست‌کم ۲ نویسه باشد.' }))
          throw new Error('برای ذخیره پیش‌نویس، نام رسمی شرکت را وارد کنید.')
        }
        const created = await apiPost<{ id: string }>('/v1/business/organizations', {
          name: snapshot.name.trim(),
          organization_type: snapshot.organization_type,
        })
        id = created.id
        orgIdRef.current = id
        setOrgId(id)
        setParams((current) => {
          const next = new URLSearchParams(current)
          next.set('draft', id)
          return next
        }, { replace: true })
      }
      const saved = await apiPatch<{ verification_status: string }>(
        `/v1/business/organizations/${id}`,
        payload,
      )
      setStatus(saved.verification_status)
      if (latestForm.current === snapshot) dirty.current = false
      setSaveStatus(latestForm.current === snapshot ? 'ذخیره شد' : 'تغییرات تازه در انتظار ذخیره است')
      await queryClient.invalidateQueries({ queryKey: ['company-completion', id] })
      await queryClient.invalidateQueries({ queryKey: ['my-companies'] })
      await queryClient.invalidateQueries({ queryKey: ['business'] })
      return id
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : error instanceof Error ? error.message : errorMessage(error))
      setSaveStatus('ذخیره انجام نشد')
      throw error
    } finally {
      setBusy(false)
    }
  }

  function persist(): Promise<string> {
    if (saving.current) return saving.current
    const task = persistDraft().finally(() => {
      saving.current = null
    })
    saving.current = task
    return task
  }

  async function persistLatest(): Promise<string> {
    let id = await persist()
    if (dirty.current) id = await persist()
    return id
  }

  useEffect(() => {
    if (!draftLoaded || !orgId || !dirty.current || ['pending_review', 'suspended'].includes(status)) return
    const snapshot = form
    const timer = window.setTimeout(() => {
      void (async () => {
        if (saving.current) await saving.current.catch(() => undefined)
        if (snapshot !== latestForm.current || !dirty.current) return
        await persist()
      })().catch(() => undefined)
    }, 1300)
    return () => window.clearTimeout(timer)
    // Each edit schedules a save after the last change; persist serializes requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, orgId, draftLoaded, status])

  async function go(next: number) {
    if (next < step) {
      setParams((current) => {
        const updated = new URLSearchParams(current)
        updated.set('step', String(next))
        return updated
      })
      setErrors({})
      return
    }
    if (next > step && !validateStep(step)) return
    try {
      await persistLatest()
      setParams((current) => {
        const updated = new URLSearchParams(current)
        updated.set('step', String(next))
        return updated
      })
      setMessage('')
    } catch {
      /* persist already reported */
    }
  }

  async function uploadDoc(type: string, file: File) {
    const problem = validDocument(file)
    if (problem) {
      setErrors((current) => ({ ...current, [`document_${type}`]: problem }))
      return
    }
    try {
      const id = orgId || (await persistLatest())
      setBusy(true)
      const body = new FormData()
      body.set('kind', 'organization')
      body.set('identity_id', id)
      body.set('document_type', type)
      body.set('upload', file)
      await apiSendFormWithProgress('/v1/business/documents', 'POST', body, (value) =>
        setProgress((current) => ({ ...current, [type]: value })),
      )
      setErrors((current) => ({ ...current, [`document_${type}`]: '' }))
      await queryClient.invalidateQueries({ queryKey: ['company-docs', id] })
      await queryClient.invalidateQueries({ queryKey: ['company-completion', id] })
    } catch (error) {
      setErrors((current) => ({ ...current, [`document_${type}`]: errorMessage(error) }))
    } finally {
      setBusy(false)
    }
  }

  async function uploadImage(slot: 'logo' | 'cover', file: File) {
    const problem = validImage(file)
    if (problem) {
      setErrors((current) => ({ ...current, [slot]: problem }))
      return
    }
    try {
      const id = orgId || (await persistLatest())
      setBusy(true)
      const body = new FormData()
      body.set('slot', slot)
      body.set('upload', file)
      await apiSendFormWithProgress(`/v1/business/organizations/${id}/image`, 'POST', body, (value) =>
        setProgress((current) => ({ ...current, [slot]: value })),
      )
      setErrors((current) => ({ ...current, [slot]: '' }))
    } catch (error) {
      setErrors((current) => ({ ...current, [slot]: errorMessage(error) }))
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (submitting.current) return
    if (!confirmed) {
      setErrors((current) => ({ ...current, confirmed: 'تأیید صحت اطلاعات الزامی است.' }))
      return
    }
    if (!validateStep(5) && !completion.data?.can_submit) return
    submitting.current = true
    try {
      const id = await persistLatest()
      await apiPost(`/v1/business/organizations/${id}/submit`, {})
      await queryClient.invalidateQueries({ queryKey: ['business'] })
      navigate('/business')
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      submitting.current = false
    }
  }

  if (!auth.data) {
    return <RegistrationGate returnTo="/business/company/register?step=1" title="ثبت شرکت" />
  }

  const locked = status === 'pending_review' || status === 'suspended'
  const selectedIndustry = (industries.data?.items ?? []).find((item) => item.id === form.industry_id)

  return (
    <RegistrationShell
      title="ثبت شرکت"
      kicker="هویت حقوقی"
      steps={steps}
      step={step}
      maxStep={maxStep}
      percentage={completion.data?.percentage ?? Math.round(((step - 1) / 6) * 100)}
      saveStatus={saveStatus}
      onStep={(value) => void go(value)}
    >
      {message && (
        <div className="tr-alert tr-alert-error" role="alert">
          {message}
        </div>
      )}
      {rejectionReason && status === 'rejected' && (
        <div className="tr-alert tr-alert-error" role="status">
          درخواست پیشین نیازمند اصلاح است: {rejectionReason}
        </div>
      )}
      {locked && <p className="tr-note">این پرونده در وضعیت فعلی قفل است.</p>}
      {step === 1 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۱"
            title="اطلاعات حقوقی شرکت"
            description="نام رسمی، شناسه ملی و مشخصات ثبتی شرکت را وارد کنید."
          />
        <div className="tr-form-grid">
          <label className="tr-field">
            <span>
              نوع حقوقی شرکت <em>*</em>
            </span>
            <select
              value={form.legal_entity_type}
              onChange={(event) => {
                dirty.current = true
                setForm((current) => ({ ...current, legal_entity_type: event.target.value }))
              }}
            >
              <option value="">انتخاب کنید</option>
              {legalTypes.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            {errors.legal_entity_type && <small className="tr-error">{errors.legal_entity_type}</small>}
          </label>
          {legalFields.map((field) => (
            <RegistrationFieldInput
              key={field.key}
              id={`company-${field.key}`}
              field={field}
              value={String(form[field.key as keyof CompanyForm] ?? '')}
              error={errors[field.key]}
              onChange={(value) => {
                dirty.current = true
                setForm((current) => ({ ...current, [field.key]: value }))
              }}
            />
          ))}
        </div>
        </>
      )}
      {step === 2 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۲"
            title="اطلاعات نماینده قانونی"
            description="از شماره موبایل تأییدشده حساب استفاده می‌شود و نیازی به OTP دوباره نیست."
          />
        <div className="tr-form-grid">
          {representativeFields.map((field) => (
            <RegistrationFieldInput
              key={field.key}
              id={`company-${field.key}`}
              field={field}
              value={String(form[field.key as keyof CompanyForm] ?? '')}
              error={errors[field.key]}
              onChange={(value) => {
                dirty.current = true
                setForm((current) => ({ ...current, [field.key]: value }))
              }}
            />
          ))}
          <fieldset className="tr-choices">
            <legend>
              نسبت با شرکت <em>*</em>
            </legend>
            <div className="tr-choice-grid">
              {[
                ['owner', 'مالک یا مدیرعامل'],
                ['authorized_representative', 'نماینده قانونی'],
              ].map(([value, label]) => (
                <label key={value} className="tr-choice">
                  <input
                    type="radio"
                    name="relationship"
                    checked={form.representative_relationship === value}
                    onChange={() => {
                      dirty.current = true
                      setForm((current) => ({ ...current, representative_relationship: value }))
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
            {errors.representative_relationship && (
              <small className="tr-error">{errors.representative_relationship}</small>
            )}
          </fieldset>
        </div>
        </>
      )}
      {step === 3 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۳"
            title="زمینه فعالیت شرکت"
            description="صنعت و محصولات را از فهرست منتشرشده کارفنسا انتخاب کنید."
          />
        <div className="tr-form-grid">
          <label className="tr-field">
            <span>
              صنعت <em>*</em>
            </span>
            <select
              value={form.industry_id ?? ''}
              onChange={(event) => {
                dirty.current = true
                setForm((current) => ({
                  ...current,
                  industry_id: event.target.value ? Number(event.target.value) : null,
                }))
              }}
            >
              <option value="">انتخاب صنعت منتشرشده</option>
              {(industries.data?.items ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name_fa}
                </option>
              ))}
            </select>
            {errors.industry_id && <small className="tr-error">{errors.industry_id}</small>}
          </label>
          <fieldset className="tr-choices">
            <legend>
              نوع فعالیت <em>*</em>
            </legend>
            <div className="tr-choice-grid">
              {organizationTypes.map(([value, label]) => (
                <label key={value} className="tr-choice">
                  <input
                    type="radio"
                    name="org-type"
                    checked={form.organization_type === value}
                    onChange={() => {
                      dirty.current = true
                      setForm((current) => ({ ...current, organization_type: value }))
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {selectedIndustry?.products?.length ? (
            <div className="tr-note">
              محصولات مرتبط این صنعت:{' '}
              {selectedIndustry.products.map((item) => item.name_fa).join('، ')}
            </div>
          ) : null}
          <RegistrationFieldInput
            id="company-products"
            field={{
              key: 'products_services',
              label: 'محصولات و خدمات',
              required: true,
              rows: 4,
            }}
            value={form.products_services}
            error={errors.products_services}
            onChange={(value) => {
              dirty.current = true
              setForm((current) => ({ ...current, products_services: value }))
            }}
          />
          <RegistrationFieldInput
            id="company-license"
            field={{
              key: 'activity_license_number',
              label: 'شماره مجوز فعالیت در صورت نیاز',
              hint: 'اگر مجوز لازم دارید، شماره را وارد کنید تا بارگذاری مدرک الزامی شود.',
            }}
            value={form.activity_license_number}
            onChange={(value) => {
              dirty.current = true
              setForm((current) => ({ ...current, activity_license_number: value }))
            }}
          />
        </div>
        </>
      )}
      {step === 4 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۴"
            title="اطلاعات تماس و موقعیت"
            description="نشانی محل فعالیت شرکت برای بررسی مدیریت ثبت می‌شود."
          />
        <div className="tr-form-grid">
          <label className="tr-field">
            <span>
              استان <em>*</em>
            </span>
            <select
              value={form.province_id ?? ''}
              onChange={(event) => {
                dirty.current = true
                setForm((current) => ({
                  ...current,
                  province_id: event.target.value ? Number(event.target.value) : null,
                  city_id: null,
                }))
              }}
            >
              <option value="">انتخاب استان</option>
              {(provinces.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name_fa}
                  </option>
                ))}
            </select>
            {errors.province_id && <small className="tr-error">{errors.province_id}</small>}
          </label>
          <label className="tr-field">
            <span>
              شهر <em>*</em>
            </span>
            <select
              value={form.city_id ?? ''}
              onChange={(event) => {
                dirty.current = true
                setForm((current) => ({
                  ...current,
                  city_id: event.target.value ? Number(event.target.value) : null,
                }))
              }}
            >
              <option value="">انتخاب شهر</option>
              {(cities.data ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name_fa}
                </option>
              ))}
            </select>
            {errors.city_id && <small className="tr-error">{errors.city_id}</small>}
          </label>
          {contactFields.map((field) => (
            <RegistrationFieldInput
              key={field.key}
              id={`company-${field.key}`}
              field={field}
              value={String(form[field.key as keyof CompanyForm] ?? '')}
              error={errors[field.key]}
              onChange={(value) => {
                dirty.current = true
                setForm((current) => ({ ...current, [field.key]: value }))
              }}
            />
          ))}
        </div>
        </>
      )}
      {step === 5 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۵"
            title="مدارک و مستندات"
            description="مدارک هویتی و ثبتی فقط برای بررسی مدیریت بارگذاری می‌شوند و عمومی نیستند."
          />
          <div className="tr-media-grid">
            {(['logo', 'cover'] as const).map((slot) => (
              <label key={slot} className="tr-media">
                <span>{slot === 'logo' ? 'لوگوی شرکت' : 'تصویر کاور'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void uploadImage(slot, file)
                  }}
                />
                {progress[slot] ? <small>بارگذاری {progress[slot]}٪</small> : null}
                {errors[slot] && <small className="tr-error">{errors[slot]}</small>}
              </label>
            ))}
          </div>
          <div className="tr-document-grid">
            {requiredDocs.map((item) => {
              const uploaded = (documents.data ?? []).find((row) => row.document_type === item.type)
              return (
                <article className="tr-document" key={item.type}>
                  <h3>{item.label}</h3>
                  <p>{uploaded ? 'بارگذاری شده' : 'هنوز بارگذاری نشده'}</p>
                  <label className="tr-upload">
                    انتخاب فایل
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (file) void uploadDoc(item.type, file)
                      }}
                    />
                  </label>
                  {progress[item.type] ? <small>بارگذاری {progress[item.type]}٪</small> : null}
                </article>
              )
            })}
          </div>
        </>
      )}
      {step === 6 && (
        <div className="tr-review">
          <RegistrationStepHeader
            kicker="مرحله ۶"
            title="بازبینی و ثبت نهایی"
            description="پیش از ارسال، اطلاعات را بررسی کنید. قالب شناسه ملی احراز دولتی نیست."
          />
          <dl>
            <div>
              <dt>شرکت</dt>
              <dd>{form.name}</dd>
            </div>
            <div>
              <dt>شناسه ملی</dt>
              <dd>{form.national_id}</dd>
            </div>
            <div>
              <dt>نماینده</dt>
              <dd>
                {form.representative_first_name} {form.representative_last_name}
              </dd>
            </div>
            <div>
              <dt>صنعت</dt>
              <dd>{selectedIndustry?.name_fa || '—'}</dd>
            </div>
          </dl>
          {completion.data?.missing.length ? (
            <ul className="tr-missing">
              {completion.data.missing.map((item) => (
                <li key={item}>{labels[item] || item}</li>
              ))}
            </ul>
          ) : (
            <p className="tr-note">با ارسال، اطلاعات برای بررسی مدیریت فرستاده می‌شود.</p>
          )}
          <RegistrationConfirm
            checked={confirmed}
            error={errors.confirmed}
            onChange={setConfirmed}
          />
        </div>
      )}
      <RegistrationActions
        step={step}
        lastStep={6}
        busy={busy}
        canSubmit={Boolean(completion.data?.can_submit)}
        locked={locked}
        onBack={() => void go(step - 1)}
        onSave={() => void persistLatest()}
        onNext={() => void go(step + 1)}
        onSubmit={() => void submit()}
      />
      <p className="tr-note">
        <BusinessIcon name="warning" /> اعتبار قالب شناسه ملی، احراز رسمی دولتی نیست.
      </p>
    </RegistrationShell>
  )
}
