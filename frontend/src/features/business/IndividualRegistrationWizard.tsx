import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useProvinceCities } from '@/features/account/geography'
import { useAuth } from '@/features/auth/useAuth'
import { ApiError, apiGet, apiPatch, apiPost, apiSendFormWithProgress } from '@/lib/api-client'
import {
  RegistrationActions,
  RegistrationConfirm,
  RegistrationFieldInput,
  RegistrationGate,
  RegistrationShell,
  RegistrationStepHeader,
  irPersonalNationalIdValid,
  normalizeDigits,
  validDocument,
  type RegistrationCompletion,
  type RegistrationDocument,
  type RegistrationField,
} from './registration-shared'

type Country = { id: number; name_fa: string; iso2: string }
type Province = { id: number; name_fa: string }
type Industry = { id: number; name_fa: string }
type IndividualForm = {
  display_name: string
  first_name: string
  last_name: string
  national_id: string
  professional_title: string
  bio: string
  industry_id: number | null
  products_services: string
  activity_license_number: string
  country_id: number | null
  province_id: number | null
  city_id: number | null
  public_phone: string
  public_email: string
  activity_address: string
  postal_code: string
}
type IndividualRecord = IndividualForm & {
  id: number
  verification_status: string
  rejection_reason: string
}

const steps = [
  'اطلاعات هویتی',
  'فعالیت حرفه‌ای',
  'موقعیت و راه‌های ارتباطی',
  'مدارک احراز هویت',
  'بازبینی و ارسال',
]
const emptyForm: IndividualForm = {
  display_name: '',
  first_name: '',
  last_name: '',
  national_id: '',
  professional_title: '',
  bio: '',
  industry_id: null,
  products_services: '',
  activity_license_number: '',
  country_id: null,
  province_id: null,
  city_id: null,
  public_phone: '',
  public_email: '',
  activity_address: '',
  postal_code: '',
}
const identityFields: RegistrationField[] = [
  { key: 'first_name', label: 'نام', required: true },
  { key: 'last_name', label: 'نام خانوادگی', required: true },
  { key: 'national_id', label: 'کد ملی یا شماره مدرک هویتی', required: true },
  { key: 'display_name', label: 'نام نمایشی کسب‌وکار', required: true },
]
const activityFields: RegistrationField[] = [
  { key: 'professional_title', label: 'عنوان حرفه‌ای', required: true },
  { key: 'bio', label: 'معرفی تخصص و تجربه', required: true, rows: 4 },
  { key: 'products_services', label: 'محصولات و خدمات', required: true, rows: 4 },
]
const contactFields: RegistrationField[] = [
  { key: 'activity_address', label: 'نشانی محل فعالیت', required: true, rows: 3 },
  { key: 'postal_code', label: 'کد پستی' },
  { key: 'public_phone', label: 'موبایل تأییدشده حساب', required: true, type: 'tel' },
  { key: 'public_email', label: 'ایمیل کاری', type: 'email' },
]
const labels: Record<string, string> = {
  first_name: 'نام',
  last_name: 'نام خانوادگی',
  national_id: 'کد ملی یا مدرک هویتی',
  display_name: 'نام نمایشی کسب‌وکار',
  professional_title: 'عنوان حرفه‌ای',
  bio: 'معرفی تخصص و تجربه',
  industry_id: 'زمینه فعالیت',
  products_services: 'محصولات و خدمات',
  country_id: 'کشور',
  province_id: 'استان',
  city_id: 'شهر',
  activity_address: 'نشانی محل فعالیت',
  postal_code: 'کد پستی',
  public_phone: 'موبایل',
  document_identity: 'مدرک هویتی',
  document_activity_license: 'مجوز فعالیت',
}

function messageFrom(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.'
}

function normalizedPhone(value: string) {
  return normalizeDigits(value).replace(/\D/g, '')
}

export function IndividualRegistrationWizard() {
  const auth = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState<IndividualForm>(emptyForm)
  const [profileId, setProfileId] = useState<number | null>(null)
  const profileIdRef = useRef<number | null>(null)
  const [status, setStatus] = useState('draft')
  const [rejectionReason, setRejectionReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [saveStatus, setSaveStatus] = useState('آماده ذخیره')
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [progress, setProgress] = useState(0)
  const dirty = useRef(false)
  const hydrated = useRef(false)
  const saving = useRef<Promise<number> | null>(null)
  const submitting = useRef(false)
  const latestForm = useRef(form)
  latestForm.current = form

  const profile = useQuery({
    queryKey: ['business', 'individual-registration'],
    enabled: Boolean(auth.data),
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await apiGet<IndividualRecord>('/v1/business/individual', undefined, signal)
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
  })
  const countries = useQuery({
    queryKey: ['geo-countries'],
    queryFn: ({ signal }) => apiGet<Country[]>('/v1/geography/countries/', undefined, signal),
  })
  const selectedCountry =
    countries.data?.find((item) => item.id === form.country_id) ??
    countries.data?.find((item) => item.iso2 === 'IR')
  const countryId = form.country_id ?? selectedCountry?.id ?? null
  const provinces = useQuery({
    queryKey: ['registration-provinces', selectedCountry?.iso2],
    enabled: Boolean(selectedCountry),
    queryFn: ({ signal }) =>
      apiGet<Province[]>(
        '/v1/geography/provinces/',
        { country: selectedCountry?.iso2 },
        signal,
      ),
  })
  const cities = useProvinceCities(form.province_id ? String(form.province_id) : '')
  const industries = useQuery({
    queryKey: ['industry-profiles-catalog'],
    queryFn: ({ signal }) =>
      apiGet<{ items: Industry[] }>(
        '/v1/geography/industry-profiles/',
        { limit: 100, offset: 0 },
        signal,
      ),
  })
  const documents = useQuery({
    queryKey: ['individual-registration-documents', profileId],
    enabled: profileId !== null,
    queryFn: ({ signal }) =>
      apiGet<RegistrationDocument[]>(
        '/v1/business/documents',
        { kind: 'individual', identity_id: String(profileId) },
        signal,
      ),
  })
  const completion = useQuery({
    queryKey: ['individual-registration-completion', profileId],
    enabled: profileId !== null,
    queryFn: ({ signal }) =>
      apiGet<RegistrationCompletion>('/v1/business/individual/completion', undefined, signal),
  })

  useEffect(() => {
    if (!auth.data) return
    setForm((current) => ({
      ...current,
      first_name: current.first_name || auth.data.first_name || '',
      last_name: current.last_name || auth.data.last_name || '',
      display_name:
        current.display_name ||
        `${auth.data.first_name || ''} ${auth.data.last_name || ''}`.trim(),
      public_phone: current.public_phone || auth.data.phone || '',
      country_id: current.country_id ?? countries.data?.find((item) => item.iso2 === 'IR')?.id ?? null,
    }))
  }, [auth.data, countries.data])

  useEffect(() => {
    if (!profile.isSuccess || hydrated.current) return
    hydrated.current = true
    if (profile.data) {
      profileIdRef.current = profile.data.id
      setProfileId(profile.data.id)
      setStatus(profile.data.verification_status)
      setRejectionReason(profile.data.rejection_reason || '')
      setForm({ ...emptyForm, ...profile.data })
      setSaveStatus('پیش‌نویس بازیابی شد')
    }
  }, [profile.data, profile.isSuccess])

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
    const items = [{ type: 'identity', label: 'مدرک هویتی' }]
    if (form.activity_license_number.trim()) {
      items.push({ type: 'activity_license', label: 'مجوز فعالیت' })
    }
    return items
  }, [form.activity_license_number])

  function errorsForStep(current: number) {
    const next: Record<string, string> = {}
    const need = (key: keyof IndividualForm, label: string) => {
      if (!String(form[key] ?? '').trim()) next[key] = `${label} ضروری است.`
    }
    if (current === 1) {
      identityFields.forEach((field) => need(field.key as keyof IndividualForm, field.label))
      const identity = normalizeDigits(form.national_id)
      if (identity && selectedCountry?.iso2 === 'IR' && !irPersonalNationalIdValid(identity)) {
        next.national_id = 'کد ملی واردشده معتبر نیست.'
      } else if (identity && selectedCountry?.iso2 !== 'IR' && !/^[A-Za-z0-9-]{8,20}$/.test(identity)) {
        next.national_id = 'شماره مدرک هویتی معتبر نیست.'
      }
      if (form.display_name.trim().length < 2) {
        next.display_name = 'نام نمایشی باید دست‌کم ۲ نویسه باشد.'
      }
    }
    if (current === 2) {
      activityFields.forEach((field) => need(field.key as keyof IndividualForm, field.label))
      if (!form.industry_id) next.industry_id = 'زمینه فعالیت را انتخاب کنید.'
    }
    if (current === 3) {
      if (!countryId) next.country_id = 'کشور را انتخاب کنید.'
      if (!form.province_id) next.province_id = 'استان را انتخاب کنید.'
      if (!form.city_id) next.city_id = 'شهر را انتخاب کنید.'
      contactFields.forEach((field) => {
        if (field.required) need(field.key as keyof IndividualForm, field.label)
      })
      if (
        auth.data?.phone &&
        normalizedPhone(form.public_phone) !== normalizedPhone(auth.data.phone)
      ) {
        next.public_phone = 'موبایل باید همان شماره تأییدشده حساب باشد.'
      } else if (!auth.data?.phone) {
        next.public_phone = 'حساب کاربری شماره موبایل تأییدشده ندارد.'
      }
      if (selectedCountry?.iso2 === 'IR' && !/^\d{10}$/.test(normalizeDigits(form.postal_code))) {
        next.postal_code = 'کد پستی باید ۱۰ رقم باشد.'
      }
      if (form.public_phone && !/^\+?[0-9\s()-]{8,20}$/.test(normalizeDigits(form.public_phone))) {
        next.public_phone = 'شماره موبایل معتبر نیست.'
      }
      if (form.public_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.public_email)) {
        next.public_email = 'ایمیل معتبر نیست.'
      }
    }
    if (current === 4) {
      for (const item of requiredDocs) {
        if (
          !(documents.data ?? []).some(
            (row) => row.document_type === item.type && row.review_status !== 'rejected',
          )
        ) {
          next[`document_${item.type}`] = `بارگذاری ${item.label} الزامی است.`
        }
      }
    }
    return next
  }

  const requestedStep = Number(params.get('step') || '1')
  const maxStep = (() => {
    for (let index = 1; index <= 4; index += 1) {
      if (Object.keys(errorsForStep(index)).length) return index
    }
    return 5
  })()
  const step = Math.min(maxStep, Number.isInteger(requestedStep) ? Math.max(1, requestedStep) : 1)

  useEffect(() => {
    if (!profile.isSuccess || (profileId !== null && documents.isPending)) return
    if (requestedStep !== step) {
      setParams((current) => {
        const next = new URLSearchParams(current)
        next.set('step', String(step))
        return next
      }, { replace: true })
    }
  }, [documents.isPending, profile.isSuccess, profileId, requestedStep, setParams, step])

  async function persistDraft() {
    const snapshot = latestForm.current
    setBusy(true)
    setSaveStatus('در حال ذخیره…')
    const payload = {
      ...snapshot,
      national_id: normalizeDigits(snapshot.national_id),
      postal_code: normalizeDigits(snapshot.postal_code),
      public_phone: normalizeDigits(snapshot.public_phone),
      country_id: countryId,
    }
    try {
      let saved: IndividualRecord
      if (profileIdRef.current === null) {
        saved = await apiPost<IndividualRecord>('/v1/business/individual', payload)
        profileIdRef.current = saved.id
        setProfileId(saved.id)
      } else {
        saved = await apiPatch<IndividualRecord>('/v1/business/individual', payload)
      }
      setStatus(saved.verification_status)
      setRejectionReason(saved.rejection_reason || '')
      if (latestForm.current === snapshot) dirty.current = false
      setSaveStatus(latestForm.current === snapshot ? 'ذخیره شد' : 'تغییرات تازه در انتظار ذخیره است')
      await queryClient.invalidateQueries({ queryKey: ['individual-registration-completion'] })
      await queryClient.invalidateQueries({ queryKey: ['individual-registration-documents'] })
      await queryClient.invalidateQueries({ queryKey: ['business'] })
      return saved.id
    } catch (error) {
      setMessage(messageFrom(error))
      setSaveStatus('ذخیره انجام نشد')
      throw error
    } finally {
      setBusy(false)
    }
  }

  function persist(): Promise<number> {
    if (saving.current) return saving.current
    const task = persistDraft().finally(() => {
      saving.current = null
    })
    saving.current = task
    return task
  }

  async function persistLatest(): Promise<number> {
    let id = await persist()
    if (dirty.current) id = await persist()
    return id
  }

  useEffect(() => {
    if (profileId === null || !dirty.current || ['pending_review', 'suspended'].includes(status)) return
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
  }, [form, profileId, status])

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
    const stepErrors = errorsForStep(step)
    setErrors(stepErrors)
    if (next > step && Object.keys(stepErrors).length) return
    try {
      await persistLatest()
      setParams((current) => {
        const updated = new URLSearchParams(current)
        updated.set('step', String(next))
        return updated
      })
      setMessage('')
    } catch {
      // persist already displayed the error.
    }
  }

  async function uploadDocument(type: string, file: File) {
    const problem = validDocument(file)
    if (problem) {
      setErrors((current) => ({ ...current, [`document_${type}`]: problem }))
      return
    }
    try {
      const id = profileId ?? (await persistLatest())
      setBusy(true)
      const body = new FormData()
      body.set('kind', 'individual')
      body.set('identity_id', String(id))
      body.set('document_type', type)
      body.set('upload', file)
      await apiSendFormWithProgress('/v1/business/documents', 'POST', body, setProgress)
      setErrors((current) => ({ ...current, [`document_${type}`]: '' }))
      await queryClient.invalidateQueries({ queryKey: ['individual-registration-documents', id] })
      await queryClient.invalidateQueries({ queryKey: ['individual-registration-completion', id] })
    } catch (error) {
      setErrors((current) => ({ ...current, [`document_${type}`]: messageFrom(error) }))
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
    const stepErrors = errorsForStep(4)
    setErrors(stepErrors)
    if (Object.keys(stepErrors).length || !completion.data?.can_submit) return
    submitting.current = true
    try {
      const id = await persistLatest()
      await apiPost(`/v1/business/individual/submit`, {})
      await queryClient.invalidateQueries({ queryKey: ['business'] })
      await queryClient.invalidateQueries({ queryKey: ['business', 'individual-registration'] })
      navigate(`/business?registration=individual&identity=${id}`)
    } catch (error) {
      setMessage(messageFrom(error))
    } finally {
      submitting.current = false
    }
  }

  if (auth.isPending) {
    return <RegistrationGate returnTo="/business/individual/register?step=1" title="ثبت فعالیت فردی" />
  }
  if (!auth.data) {
    return <RegistrationGate returnTo="/business/individual/register?step=1" title="ثبت فعالیت فردی" />
  }

  const locked = status === 'pending_review' || status === 'suspended'
  const selectedIndustry = (industries.data?.items ?? []).find(
    (item) => item.id === form.industry_id,
  )

  return (
    <RegistrationShell
      title="ثبت فعالیت فردی"
      kicker="هویت حقیقی"
      steps={steps}
      step={step}
      maxStep={maxStep}
      percentage={completion.data?.percentage ?? Math.round(((step - 1) / steps.length) * 100)}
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
            title="اطلاعات هویتی"
            description="مشخصات فرد مسئول فعالیت را مطابق حساب کاربری و مدرک هویتی وارد کنید."
          />
          <div className="tr-form-grid">
            {identityFields.map((field) => (
              <RegistrationFieldInput
                key={field.key}
                id={`individual-${field.key}`}
                field={field}
                value={String(form[field.key as keyof IndividualForm] ?? '')}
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
            title="زمینه فعالیت حرفه‌ای"
            description="تخصص، محصولات یا خدمات قابل ارائه را برای معرفی فعالیت اقتصادی ثبت کنید."
          />
          <div className="tr-form-grid">
            {activityFields.slice(0, 1).map((field) => (
              <RegistrationFieldInput
                key={field.key}
                id={`individual-${field.key}`}
                field={field}
                value={String(form[field.key as keyof IndividualForm] ?? '')}
                error={errors[field.key]}
                onChange={(value) => {
                  dirty.current = true
                  setForm((current) => ({ ...current, [field.key]: value }))
                }}
              />
            ))}
            <label className="tr-field" htmlFor="individual-industry">
              <span>زمینه فعالیت <em>*</em></span>
              <select
                id="individual-industry"
                value={form.industry_id ?? ''}
                aria-invalid={Boolean(errors.industry_id)}
                onChange={(event) => {
                  dirty.current = true
                  setForm((current) => ({
                    ...current,
                    industry_id: event.target.value ? Number(event.target.value) : null,
                  }))
                }}
              >
                <option value="">انتخاب زمینه فعالیت</option>
                {(industries.data?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>{item.name_fa}</option>
                ))}
              </select>
              {errors.industry_id && <small className="tr-error" role="alert">{errors.industry_id}</small>}
            </label>
            {activityFields.slice(1).map((field) => (
              <RegistrationFieldInput
                key={field.key}
                id={`individual-${field.key}`}
                field={field}
                value={String(form[field.key as keyof IndividualForm] ?? '')}
                error={errors[field.key]}
                onChange={(value) => {
                  dirty.current = true
                  setForm((current) => ({ ...current, [field.key]: value }))
                }}
              />
            ))}
            <RegistrationFieldInput
              id="individual-license"
              field={{
                key: 'activity_license_number',
                label: 'شماره مجوز فعالیت در صورت نیاز',
                hint: 'فقط اگر فعالیت شما به مجوز نیاز دارد وارد کنید؛ در این صورت مدرک آن نیز لازم می‌شود.',
              }}
              value={form.activity_license_number}
              onChange={(value) => {
                dirty.current = true
                setForm((current) => ({ ...current, activity_license_number: value }))
              }}
            />
            {selectedIndustry && <p className="tr-note">{selectedIndustry.name_fa}</p>}
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۳"
            title="موقعیت و راه‌های ارتباطی"
            description="نشانی و شماره تماس فعالیت را ثبت کنید. شماره موبایل باید با حساب تأییدشده شما یکسان باشد."
          />
          <div className="tr-form-grid">
            <label className="tr-field" htmlFor="individual-country">
              <span>کشور <em>*</em></span>
              <select
                id="individual-country"
                value={countryId ?? ''}
                aria-invalid={Boolean(errors.country_id)}
                onChange={(event) => {
                  const id = event.target.value ? Number(event.target.value) : null
                  dirty.current = true
                  setForm((current) => ({ ...current, country_id: id, province_id: null, city_id: null }))
                }}
              >
                <option value="">انتخاب کشور</option>
                {(countries.data ?? []).map((country) => (
                  <option key={country.id} value={country.id}>{country.name_fa}</option>
                ))}
              </select>
              {errors.country_id && <small className="tr-error">{errors.country_id}</small>}
            </label>
            <label className="tr-field" htmlFor="individual-province">
              <span>استان <em>*</em></span>
              <select
                id="individual-province"
                value={form.province_id ?? ''}
                aria-invalid={Boolean(errors.province_id)}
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
                  <option key={item.id} value={item.id}>{item.name_fa}</option>
                ))}
              </select>
              {errors.province_id && <small className="tr-error">{errors.province_id}</small>}
            </label>
            <label className="tr-field" htmlFor="individual-city">
              <span>شهر <em>*</em></span>
              <select
                id="individual-city"
                value={form.city_id ?? ''}
                aria-invalid={Boolean(errors.city_id)}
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
                  <option key={item.id} value={item.id}>{item.name_fa}</option>
                ))}
              </select>
              {errors.city_id && <small className="tr-error">{errors.city_id}</small>}
            </label>
            {contactFields.map((field) => (
              <RegistrationFieldInput
                key={field.key}
                id={`individual-${field.key}`}
                field={field}
                value={String(form[field.key as keyof IndividualForm] ?? '')}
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

      {step === 4 && (
        <>
          <RegistrationStepHeader
            kicker="مرحله ۴"
            title="مدارک احراز هویت"
            description="مدارک فقط در فضای خصوصی بارگذاری می‌شوند و برای عموم قابل دسترسی نیستند."
          />
          <div className="tr-document-grid">
            {requiredDocs.map((item) => {
              const uploaded = (documents.data ?? []).find(
                (row) => row.document_type === item.type,
              )
              return (
                <article className="tr-document" key={item.type}>
                  <h3>{item.label}</h3>
                  <p>
                    {uploaded?.review_status === 'rejected'
                      ? `مدرک رد شده است${uploaded.rejection_reason ? `: ${uploaded.rejection_reason}` : ''}؛ نسخه اصلاح‌شده را بارگذاری کنید.`
                      : uploaded
                        ? 'مدرک بارگذاری شده است.'
                        : 'هنوز بارگذاری نشده است.'}
                  </p>
                  <label className="tr-upload">
                    انتخاب فایل
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (file) void uploadDocument(item.type, file)
                        event.currentTarget.value = ''
                      }}
                    />
                  </label>
                  {progress > 0 && progress < 100 && <small>بارگذاری {progress}٪</small>}
                  {errors[`document_${item.type}`] && (
                    <small className="tr-error" role="alert">{errors[`document_${item.type}`]}</small>
                  )}
                </article>
              )
            })}
          </div>
        </>
      )}

      {step === 5 && (
        <div className="tr-review">
          <RegistrationStepHeader
            kicker="مرحله ۵"
            title="بازبینی و ثبت نهایی"
            description="اطلاعات را بررسی کنید؛ ارسال نهایی پس از اعتبارسنجی مجدد در سرور انجام می‌شود."
          />
          <dl>
            <div><dt>فعالیت</dt><dd>{form.display_name}</dd></div>
            <div><dt>نام فرد</dt><dd>{form.first_name} {form.last_name}</dd></div>
            <div><dt>زمینه فعالیت</dt><dd>{selectedIndustry?.name_fa || '—'}</dd></div>
            <div><dt>نشانی</dt><dd>{form.activity_address || '—'}</dd></div>
            <div><dt>موبایل</dt><dd>{form.public_phone || '—'}</dd></div>
          </dl>
          {completion.data?.missing.length ? (
            <ul className="tr-missing">
              {completion.data.missing.map((item) => (
                <li key={item}>{labels[item] || item}</li>
              ))}
            </ul>
          ) : (
            <p className="tr-note">با ارسال نهایی، درخواست برای بررسی مدیریت فرستاده می‌شود.</p>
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
        lastStep={5}
        busy={busy || profile.isLoading || documents.isLoading}
        canSubmit={Boolean(completion.data?.can_submit)}
        locked={locked}
        onBack={() => void go(step - 1)}
        onSave={() => void persistLatest()}
        onNext={() => void go(step + 1)}
        onSubmit={() => void submit()}
      />
      <p className="tr-note">کد ملی یا شماره مدرک هویتی فقط برای بررسی احراز هویت استفاده می‌شود.</p>
    </RegistrationShell>
  )
}
