import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useIranProvinces, useProvinceCities } from '@/features/account/geography'
import { useAuth } from '@/features/auth/useAuth'
import {
  ApiError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiSendFormWithProgress,
} from '@/lib/api-client'
import { BusinessIcon } from './BusinessIcons'
import { TransportationGalleryManager } from './TransportationGalleryManager'
import './transport-registration.css'

const base = '/v1/transport-companies'
const legacyDraftKey = 'karfansa-transport-registration-draft'
const maxFileBytes = 5 * 1024 * 1024

type Identity = {
  kind: 'organization' | 'individual'
  id: string
  label: string
  role: string | null
  is_active_context: boolean
  verification_status?: string
}
type Choice = { code: string; name_fa: string }
type VehicleChoice = { slug: string; name_fa: string; mode_code: string | null }
type Country = { id: number; name_fa: string; iso2: string }
type Document = {
  id: string
  document_type: string
  review_status: string
  rejection_reason: string
  created_at: string
}
type Completion = { percentage: number; missing: string[]; can_submit: boolean }
type TransportForm = {
  name: string
  english_name: string
  national_id: string
  registration_number: string
  legal_company_type: string
  license_number: string
  description: string
  establishment_year: string
  representative_first_name: string
  representative_last_name: string
  representative_identity_number: string
  representative_mobile: string
  representative_position: string
  representative_relationship: string
  country_id: number | null
  province_id: number | null
  city_id: number | null
  address: string
  postal_code: string
  phone: string
  mobile: string
  email: string
  website: string
  whatsapp: string
  telegram: string
  instagram: string
  transport_type_codes: string[]
  activity_scope: string
  service_categories: string[]
  service_province_ids: number[]
  origin_country_ids: number[]
  destination_country_ids: number[]
  fleet_model: string
  fleet_capacity: string
  vehicle_type_slugs: string[]
  tracking_available: boolean | null
  insurance_available: boolean | null
  customs_services: boolean | null
  international_transportation: boolean | null
  warehousing_services: boolean | null
}
type TransportProfile = TransportForm & {
  id: string
  organization_id: string
  slug: string
  status: string
  rejection_reason: string
  logo_url?: string | null
  cover_url?: string | null
  representative_mobile_verified?: boolean
  official_email_verified?: boolean
}
type Field = {
  key: keyof TransportForm
  label: string
  required?: boolean
  type?: string
  rows?: number
  hint?: string
}

const emptyForm: TransportForm = {
  name: '',
  english_name: '',
  national_id: '',
  registration_number: '',
  legal_company_type: '',
  license_number: '',
  description: '',
  establishment_year: '',
  representative_first_name: '',
  representative_last_name: '',
  representative_identity_number: '',
  representative_mobile: '',
  representative_position: '',
  representative_relationship: '',
  country_id: null,
  province_id: null,
  city_id: null,
  address: '',
  postal_code: '',
  phone: '',
  mobile: '',
  email: '',
  website: '',
  whatsapp: '',
  telegram: '',
  instagram: '',
  transport_type_codes: [],
  activity_scope: '',
  service_categories: [],
  service_province_ids: [],
  origin_country_ids: [],
  destination_country_ids: [],
  fleet_model: '',
  fleet_capacity: '',
  vehicle_type_slugs: [],
  tracking_available: null,
  insurance_available: null,
  customs_services: null,
  international_transportation: null,
  warehousing_services: null,
}

const steps = [
  'نوع کسب‌وکار',
  'اطلاعات حقوقی',
  'مدیر و نماینده',
  'موقعیت و تماس',
  'خدمات و ناوگان',
  'رسانه‌ها',
  'مدارک و احراز هویت',
  'بررسی و ارسال',
]
const legalFields: Field[] = [
  { key: 'name', label: 'نام فارسی شرکت', required: true },
  { key: 'english_name', label: 'نام انگلیسی شرکت', required: true },
  { key: 'national_id', label: 'شناسه ملی شرکت', required: true },
  { key: 'registration_number', label: 'شماره ثبت', required: true },
  { key: 'legal_company_type', label: 'نوع حقوقی شرکت', required: true },
  { key: 'license_number', label: 'شماره مجوز فعالیت حمل‌ونقل', required: true },
  { key: 'establishment_year', label: 'سال تأسیس میلادی', required: true, type: 'number' },
  { key: 'description', label: 'معرفی شرکت', required: true, rows: 4 },
]
const representativeFields: Field[] = [
  { key: 'representative_first_name', label: 'نام', required: true },
  { key: 'representative_last_name', label: 'نام خانوادگی', required: true },
  { key: 'representative_identity_number', label: 'کد ملی یا شماره مدرک هویتی', required: true },
  { key: 'representative_mobile', label: 'موبایل تأییدشده نماینده', required: true, type: 'tel' },
  { key: 'representative_position', label: 'سمت در شرکت', required: true },
]
const contactFields: Field[] = [
  { key: 'address', label: 'نشانی کامل', required: true, rows: 3 },
  { key: 'postal_code', label: 'کد پستی' },
  { key: 'phone', label: 'تلفن ثابت شرکت', required: true, type: 'tel' },
  { key: 'mobile', label: 'موبایل شرکت', required: true, type: 'tel' },
  { key: 'email', label: 'ایمیل رسمی شرکت', required: true, type: 'email' },
  { key: 'website', label: 'وب‌سایت', type: 'url' },
  { key: 'whatsapp', label: 'واتساپ', type: 'url' },
  { key: 'telegram', label: 'تلگرام', type: 'url' },
  { key: 'instagram', label: 'اینستاگرام', type: 'url' },
]
const serviceCategories: Choice[] = [
  { code: 'freight', name_fa: 'حمل بار' },
  { code: 'express', name_fa: 'ارسال سریع' },
  { code: 'bulk', name_fa: 'بار فله' },
  { code: 'container', name_fa: 'حمل کانتینری' },
  { code: 'cold_chain', name_fa: 'زنجیره سرد' },
  { code: 'heavy_lift', name_fa: 'بار سنگین' },
  { code: 'hazardous', name_fa: 'مواد خطرناک' },
]
const capabilities: { key: keyof TransportForm; label: string }[] = [
  { key: 'tracking_available', label: 'رهگیری محموله' },
  { key: 'insurance_available', label: 'بیمه بار' },
  { key: 'customs_services', label: 'خدمات ترخیص گمرکی' },
  { key: 'international_transportation', label: 'حمل‌ونقل بین‌المللی' },
  { key: 'warehousing_services', label: 'خدمات انبارداری' },
]
const requiredDocuments = [
  { type: 'registration', label: 'گواهی ثبت شرکت' },
  { type: 'transport_license', label: 'مجوز فعالیت حمل‌ونقل' },
  { type: 'identity', label: 'مدرک هویتی نماینده' },
  { type: 'ownership_proof', label: 'مدرک مالکیت یا معرفی‌نامه قانونی' },
]
const labels: Record<string, string> = {
  ...Object.fromEntries(
    [...legalFields, ...representativeFields, ...contactFields].map(({ key, label }) => [
      key,
      label,
    ]),
  ),
  country_id: 'کشور',
  province_id: 'استان',
  city_id: 'شهر',
  transport_type_codes: 'نوع حمل‌ونقل',
  activity_scope: 'محدوده فعالیت',
  service_categories: 'دسته خدمات',
  service_province_ids: 'استان‌های تحت پوشش',
  origin_country_ids: 'کشورهای مبدأ',
  destination_country_ids: 'کشورهای مقصد',
  fleet_model: 'مدل بهره‌برداری ناوگان',
  fleet_capacity: 'ظرفیت عملیاتی',
  vehicle_type_slugs: 'نوع وسیله یا تجهیزات',
  logo: 'لوگو',
  cover: 'تصویر کاور',
  gallery: 'سه تصویر گالری',
  documents: 'مدارک',
  document_registration: 'گواهی ثبت شرکت',
  document_transport_license: 'مجوز فعالیت حمل‌ونقل',
  document_identity: 'مدرک هویتی نماینده',
  document_ownership_proof: 'مدرک مالکیت یا معرفی‌نامه قانونی',
  ...Object.fromEntries(capabilities.map(({ key, label }) => [key, label])),
}

function errorMessage(error: unknown) {
  return error instanceof ApiError ? error.message : 'ارتباط با سرور برقرار نشد. دوباره تلاش کنید.'
}

function normalizeDigits(value: string) {
  return value
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632))
}

function validImage(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return 'فقط تصویر JPEG، PNG یا WebP پذیرفته می‌شود.'
  if (!file.size || file.size > maxFileBytes) return 'حجم تصویر باید بین صفر و ۵ مگابایت باشد.'
  return ''
}

function validDocument(file: File) {
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return 'فقط فایل PDF، JPEG، PNG یا WebP پذیرفته می‌شود.'
  if (!file.size || file.size > maxFileBytes) return 'حجم مدرک باید بین صفر و ۵ مگابایت باشد.'
  return ''
}

function FieldInput({
  field,
  value,
  error,
  onChange,
}: {
  field: Field
  value: string
  error?: string
  onChange: (value: string) => void
}) {
  const id = `transport-${field.key}`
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

function MultiChoice({
  label,
  choices,
  selected,
  onChange,
}: {
  label: string
  choices: Choice[]
  selected: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <fieldset className="tr-choices">
      <legend>
        {label} <em>*</em>
      </legend>
      <div className="tr-choice-grid">
        {choices.map((choice) => (
          <label key={choice.code} className="tr-choice">
            <input
              type="checkbox"
              checked={selected.includes(choice.code)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selected, choice.code]
                    : selected.filter((item) => item !== choice.code),
                )
              }
            />
            <span>{choice.name_fa}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function TransportRegistrationWizard() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const { data: user, isPending: authPending } = useAuth()
  const identities = useQuery({
    queryKey: ['business', 'identities'],
    queryFn: ({ signal }) =>
      apiGet<{ identities: Identity[]; active: Identity | null }>(
        '/v1/business/identities',
        undefined,
        signal,
      ),
    enabled: Boolean(user),
  })
  const activeOrganization =
    identities.data?.active?.kind === 'organization' &&
    ['owner', 'admin'].includes(identities.data.active.role || '') &&
    identities.data.active.verification_status !== 'suspended'
      ? identities.data.active
      : null
  const [selection, setSelection] = useState<string>('')
  const requestedStep = Number(searchParams.get('step'))
  const step = Number.isInteger(requestedStep)
    ? Math.min(steps.length - 1, Math.max(0, requestedStep))
    : 0
  const setStep = (next: number | ((current: number) => number)) => {
    const value = typeof next === 'function' ? next(step) : next
    setSearchParams((current) => {
      const updated = new URLSearchParams(current)
      updated.set('step', String(Math.min(steps.length - 1, Math.max(0, value))))
      return updated
    })
  }
  const [form, setForm] = useState<TransportForm>({ ...emptyForm })
  const [profile, setProfile] = useState<TransportProfile | null>(null)
  const [completion, setCompletion] = useState<Completion | null>(null)
  const [documents, setDocuments] = useState<Document[]>([])
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({})
  const [localPreview, setLocalPreview] = useState<Record<string, string>>({})
  const [mobileCode, setMobileCode] = useState('')
  const [emailCode, setEmailCode] = useState('')
  const saving = useRef<Promise<void> | null>(null)
  const profileRef = useRef<TransportProfile | null>(null)
  const createdOrganizationId = useRef('')
  const submitting = useRef(false)
  const lastAutoSaveFailure = useRef(-1)
  const draftVersion = useRef(0)
  useEffect(() => {
    // Earlier versions stored legal identity fields in localStorage. Remove that
    // copy without reading it; saved drafts are restored from the private API.
    try { localStorage.removeItem(legacyDraftKey) } catch { /* Storage may be blocked. */ }
  }, [])
  const effectiveSelection = selection || activeOrganization?.id || 'new'
  const selectedId = effectiveSelection === 'new' ? '' : effectiveSelection
  const provinces = useIranProvinces()
  const cities = useProvinceCities(form.province_id ? String(form.province_id) : '')
  const countries = useQuery({
    queryKey: ['countries'],
    queryFn: ({ signal }) => apiGet<Country[]>('/v1/geography/countries/', undefined, signal),
    enabled: Boolean(user),
  })
  const selectedCountry = countries.data?.find((country) => country.id === form.country_id)
  const locationProvinces = useQuery({
    queryKey: ['location-provinces', selectedCountry?.iso2],
    queryFn: ({ signal }) =>
      apiGet<{ id: number; name_fa: string }[]>(
        '/v1/geography/provinces/',
        { country: selectedCountry?.iso2 },
        signal,
      ),
    enabled: Boolean(selectedCountry),
  })
  const modes = useQuery({
    queryKey: ['transport-modes'],
    queryFn: ({ signal }) => apiGet<Choice[]>(`${base}/transport-types/`, undefined, signal),
    enabled: Boolean(user),
  })
  const vehicles = useQuery({
    queryKey: ['transport-vehicles'],
    queryFn: ({ signal }) => apiGet<VehicleChoice[]>(`${base}/vehicle-types/`, undefined, signal),
    enabled: Boolean(user),
  })

  useEffect(() => {
    if (!selectedId || !user) return
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        if (activeOrganization?.id !== selectedId)
          await apiPost('/v1/business/identity', { kind: 'organization', id: selectedId })
        const loaded = await apiGet<TransportProfile>(`${base}/my-profile/`).catch(
          (error: unknown) => {
            if (error instanceof ApiError && error.status === 404) return null
            throw error
          },
        )
        if (cancelled) return
        setProfile(loaded)
        profileRef.current = loaded
        if (loaded) {
          setForm({
            ...emptyForm,
            ...loaded,
            establishment_year: String(loaded.establishment_year || ''),
          })
          setDirty(false)
          const [status, docs] = await Promise.all([
            apiGet<Completion>(`${base}/my-profile/completion/`),
            apiGet<Document[]>(`${base}/my-profile/documents/`),
          ])
          if (!cancelled) {
            setCompletion(status)
            setDocuments(docs)
          }
        } else {
          const org = await apiGet<Partial<TransportForm>>(
            `/v1/business/organizations/${selectedId}`,
          )
          if (!cancelled) setForm({ ...emptyForm, ...org, establishment_year: '' })
        }
      } catch (error) {
        if (!cancelled) setProblem(errorMessage(error))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    queueMicrotask(() => {
      if (!cancelled) void load()
    })
    return () => {
      cancelled = true
    }
  }, [selectedId, user, activeOrganization?.id])

  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (!dirty) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  useEffect(() => {
    if (step !== 7 || !profile?.id) return
    let cancelled = false
    void apiGet<Completion>(`${base}/my-profile/completion/`).then((status) => {
      if (!cancelled) setCompletion(status)
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [step, profile?.id])

  const update = <K extends keyof TransportForm>(key: K, value: TransportForm[K]) => {
    setForm((current) => {
      const next = { ...current, [key]: value }
      return next
    })
    setDirty(true)
    draftVersion.current += 1
    setNotice('')
    setFieldErrors((current) => ({ ...current, [key]: '' }))
  }

  const refresh = async () => {
    const [nextProfile, status, docs] = await Promise.all([
      apiGet<TransportProfile>(`${base}/my-profile/`),
      apiGet<Completion>(`${base}/my-profile/completion/`),
      apiGet<Document[]>(`${base}/my-profile/documents/`),
    ])
    setProfile(nextProfile)
    profileRef.current = nextProfile
    setCompletion(status)
    setDocuments(docs)
  }

  const persist = async (snapshot: TransportForm) => {
    if (saving.current) await saving.current
    const task = (async () => {
      const version = draftVersion.current
      let createdId = ''
      setBusy(true)
      try {
        if (effectiveSelection === 'new' && !profileRef.current) {
          if (snapshot.name.trim().length < 2) return
          const created = await apiPost<TransportProfile>(`${base}/registration/`, {
            name: snapshot.name.trim(),
          })
          createdId = created.organization_id
          createdOrganizationId.current = createdId
          profileRef.current = created
          setProfile(created)
        }
        const targetOrganizationId = createdId || selectedId || createdOrganizationId.current
        if (
          targetOrganizationId &&
          !createdId && activeOrganization?.id !== targetOrganizationId
        ) {
          await apiPost('/v1/business/identity', {
            kind: 'organization',
            id: targetOrganizationId,
          })
        }
        if (!profileRef.current) {
          const draft = await apiPost<TransportProfile>(`${base}/my-profile/`, {})
          setProfile(draft)
          profileRef.current = draft
        }
        const payload: Record<string, unknown> = {
          ...snapshot,
          establishment_year: snapshot.establishment_year
            ? Number(normalizeDigits(snapshot.establishment_year))
            : null,
          national_id: normalizeDigits(snapshot.national_id),
          registration_number: normalizeDigits(snapshot.registration_number),
          representative_identity_number: normalizeDigits(snapshot.representative_identity_number),
          postal_code: normalizeDigits(snapshot.postal_code),
        }
        for (const key of ['representative_relationship', 'activity_scope', 'fleet_model']) {
          if (!payload[key]) delete payload[key]
        }
        await apiPatch(`${base}/my-profile/`, payload)
        await refresh()
        if (targetOrganizationId && effectiveSelection === 'new') {
          setSelection(targetOrganizationId)
          await queryClient.invalidateQueries({ queryKey: ['business'] })
        }
        if (version === draftVersion.current) setDirty(false)
        setProblem('')
        setNotice('پیش‌نویس ذخیره شد.')
      } catch (error) {
        lastAutoSaveFailure.current = version
        setProblem(errorMessage(error))
        throw error
      } finally {
        setBusy(false)
      }
    })()
    saving.current = task
    try {
      await task
    } finally {
      if (saving.current === task) saving.current = null
    }
  }

  useEffect(() => {
    if (!dirty || loading || lastAutoSaveFailure.current === draftVersion.current) return
    if (effectiveSelection === 'new' && !profileRef.current && form.name.trim().length < 2) return
    const timer = window.setTimeout(() => {
      void persist(form).catch(() => undefined)
    }, 1300)
    return () => window.clearTimeout(timer)
    // `persist` intentionally uses the latest form snapshot and serializes active saves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, dirty, loading, busy, effectiveSelection])

  const saveNow = async () => {
    if (!dirty) return
    await persist(form)
  }

  const validateStep = (index: number) => {
    const required: (keyof TransportForm)[] =
      index === 1
        ? [...legalFields.filter((field) => field.required).map((field) => field.key), 'country_id']
        : index === 2
          ? [...representativeFields.map((field) => field.key), 'representative_relationship']
          : index === 3
            ? [
                'country_id',
                'province_id',
                'city_id',
                'address',
                'phone',
                'mobile',
                'email',
                ...(selectedCountry?.iso2 === 'IR' ? ['postal_code' as const] : []),
              ]
            : index === 4
              ? [
                  'transport_type_codes',
                  'activity_scope',
                  'service_categories',
                  'fleet_model',
                  'fleet_capacity',
                  'vehicle_type_slugs',
                  ...capabilities.map((item) => item.key),
                ]
              : []
    const errors: Record<string, string> = {}
    required.forEach((key) => {
      const value = form[key]
      if (value === null || value === '' || (Array.isArray(value) && !value.length))
        errors[key] = 'این بخش ضروری است.'
    })
    if (index === 1 && form.national_id) {
      const id = normalizeDigits(form.national_id)
      if (selectedCountry?.iso2 === 'IR' && !/^\d{11}$/.test(id))
        errors.national_id = 'شناسه ملی ایران باید ۱۱ رقم باشد.'
      else if (selectedCountry?.iso2 !== 'IR' && !/^[A-Za-z0-9-]{6,20}$/.test(id))
        errors.national_id = 'شناسه ثبت شرکت معتبر نیست.'
    }
    if (
      index === 1 &&
      form.registration_number &&
      !/^[A-Za-z0-9/-]{1,30}$/.test(normalizeDigits(form.registration_number))
    )
      errors.registration_number = 'شماره ثبت معتبر نیست.'
    if (
      index === 1 &&
      form.establishment_year &&
      (Number(normalizeDigits(form.establishment_year)) < 1800 ||
        Number(normalizeDigits(form.establishment_year)) > 2100)
    )
      errors.establishment_year = 'سال تأسیس معتبر نیست.'
    if (
      index === 2 &&
      form.representative_mobile &&
      !/^\+?[0-9\s()-]{8,20}$/.test(normalizeDigits(form.representative_mobile))
    )
      errors.representative_mobile = 'شماره موبایل معتبر وارد کنید.'
    if (index === 3 && form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
      errors.email = 'ایمیل معتبر وارد کنید.'
    if (index === 3) {
      for (const key of ['phone', 'mobile'] as const)
        if (form[key] && !/^\+?[0-9\s()-]{8,20}$/.test(normalizeDigits(form[key])))
          errors[key] = 'شماره تماس معتبر وارد کنید.'
      if (
        selectedCountry?.iso2 === 'IR' &&
        form.postal_code &&
        !/^\d{10}$/.test(normalizeDigits(form.postal_code))
      )
        errors.postal_code = 'کد پستی ایران باید ۱۰ رقم باشد.'
      for (const key of ['website', 'whatsapp'] as const)
        if (form[key] && !/^https?:\/\//i.test(form[key]))
          errors[key] = 'نشانی باید با http:// یا https:// آغاز شود.'
    }
    if (
      index === 4 &&
      ['domestic', 'both'].includes(form.activity_scope) &&
      !form.service_province_ids.length
    )
      errors.service_province_ids = 'دست‌کم یک استان خدماتی انتخاب کنید.'
    if (index === 4 && ['international', 'both'].includes(form.activity_scope)) {
      if (!form.origin_country_ids.length) errors.origin_country_ids = 'کشور مبدأ را انتخاب کنید.'
      if (!form.destination_country_ids.length)
        errors.destination_country_ids = 'کشور مقصد را انتخاب کنید.'
    }
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  const next = async () => {
    if (!validateStep(step)) {
      setProblem('بخش‌های ضروری این مرحله را تکمیل کنید.')
      return
    }
    try {
      await saveNow()
      setStep((current) => Math.min(current + 1, steps.length - 1))
      setProblem('')
    } catch {
      /* Inline API error is already displayed. */
    }
  }

  const upload = async (
    slot: 'logo' | 'cover' | string,
    event: ChangeEvent<HTMLInputElement>,
    documentType?: string,
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const error = documentType ? validDocument(file) : validImage(file)
    if (error) {
      setProblem(error)
      return
    }
    let preview = ''
    try {
      await saveNow()
      if (!profile) await persist(form)
      preview = documentType ? '' : URL.createObjectURL(file)
      if (preview) setLocalPreview((current) => ({ ...current, [slot]: preview }))
      const data = new FormData()
      data.set('upload', file)
      if (documentType) data.set('document_type', documentType)
      const path = documentType
        ? `${base}/my-profile/documents/`
        : `${base}/my-profile/media/${slot}/`
      await apiSendFormWithProgress(path, 'POST', data, (percent) =>
        setUploadProgress((current) => ({ ...current, [slot]: percent })),
      )
      await refresh()
      setProblem('')
      setNotice('فایل بارگذاری شد.')
    } catch (cause) {
      setProblem(errorMessage(cause))
    } finally {
      if (preview) {
        URL.revokeObjectURL(preview)
        setLocalPreview((current) => ({ ...current, [slot]: '' }))
      }
      setUploadProgress((current) => ({ ...current, [slot]: 0 }))
    }
  }

  const deleteMedia = async (slot: 'logo' | 'cover') => {
    try {
      setBusy(true)
      await apiDelete(`${base}/my-profile/media/${slot}/`)
      await refresh()
      setNotice('تصویر حذف شد.')
      setProblem('')
    } catch (cause) {
      setProblem(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    try {
      await saveNow()
      const status = await apiGet<Completion>(`${base}/my-profile/completion/`)
      setCompletion(status)
      if (!status.can_submit) {
        setProblem('اطلاعات ضروری کامل نیست. موارد فهرست‌شده را بررسی کنید.')
        return
      }
      setBusy(true)
      await apiPost(`${base}/my-profile/submit/`, {})
      await refresh()
      await queryClient.invalidateQueries({ queryKey: ['business'] })
      setNotice('درخواست برای بررسی ارسال شد.')
      navigate('/business')
    } catch (error) {
      setProblem(errorMessage(error))
    } finally {
      setBusy(false)
      submitting.current = false
    }
  }

  const verifyContact = async (kind: 'mobile' | 'email', action: 'request' | 'confirm') => {
    try {
      await saveNow()
      setBusy(true)
      const code = kind === 'mobile' ? mobileCode : emailCode
      await apiPost(
        `${base}/my-profile/verify-${kind}/${action}/`,
        action === 'confirm' ? { code } : {},
      )
      await refresh()
      setProblem('')
      setNotice(action === 'request' ? 'کد تأیید ارسال شد.' : 'راه ارتباطی تأیید شد.')
    } catch (cause) {
      setProblem(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  if (authPending || (user && identities.isLoading))
    return (
      <div className="tr-wizard" dir="rtl" aria-busy="true">
        <div className="tr-skeleton" />
        <div className="tr-skeleton" />
      </div>
    )
  if (!user)
    return (
      <div className="tr-wizard tr-gate" dir="rtl">
        <h1>ثبت شرکت حمل‌ونقل</h1>
        <p>برای ثبت شرکت، ابتدا وارد حساب خود شوید.</p>
        <Link to="/login">ورود به حساب</Link>
      </div>
    )
  if (identities.isError)
    return (
      <div className="tr-wizard tr-gate" dir="rtl">
        <p role="alert">{errorMessage(identities.error)}</p>
        <button type="button" onClick={() => void identities.refetch()}>
          تلاش دوباره
        </button>
      </div>
    )

  return (
    <main className="tr-wizard" dir="rtl">
      <header className="management-page-header tr-header">
        <div>
          <span className="management-page-kicker">فضای مدیریت / حمل‌ونقل</span>
          <h1>ثبت و مدیریت شرکت حمل‌ونقل</h1>
          <p>اطلاعات را مرحله‌به‌مرحله تکمیل کنید. پیش‌نویس شما به‌صورت خودکار ذخیره می‌شود.</p>
        </div>
        <Link
          to="/business"
          className="tr-back"
          onClick={(event) => {
            if (dirty && !window.confirm('تغییرات ذخیره‌نشده دارید. از این صفحه خارج می‌شوید؟'))
              event.preventDefault()
          }}
        >
          <BusinessIcon name="chevron-right" /> بازگشت به داشبورد
        </Link>
      </header>
      <div className="tr-layout">
        <aside className="tr-sidebar" aria-label="پیشرفت ثبت‌نام">
          <div className="tr-progress-head">
            <strong>
              {completion ? `${completion.percentage.toLocaleString('fa-IR')}٪` : '۰٪'}
            </strong>
            <span>تکمیل پرونده</span>
          </div>
          <div
            className="tr-progress"
            role="progressbar"
            aria-valuenow={completion?.percentage || 0}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${completion?.percentage || 0}%` }} />
          </div>
          <ol>
            {steps.map((title, index) => (
              <li key={title}>
                <button
                  type="button"
                  className={step === index ? 'active' : ''}
                  onClick={() => setStep(index)}
                  aria-current={step === index ? 'step' : undefined}
                >
                  <b>{(index + 1).toLocaleString('fa-IR')}</b>
                  <span>{title}</span>
                </button>
              </li>
            ))}
          </ol>
          {profile && (
            <p className="tr-save-status">
              <BusinessIcon name="check" />{' '}
              {busy ? 'در حال ذخیره…' : dirty ? 'تغییرات ذخیره‌نشده' : 'پیش‌نویس ذخیره شده'}
            </p>
          )}
        </aside>
        <form className="tr-panel" onSubmit={submit} noValidate>
          <div className="tr-panel-heading">
            <span>
              مرحله {(step + 1).toLocaleString('fa-IR')} از {steps.length.toLocaleString('fa-IR')}
            </span>
            <h2>{steps[step]}</h2>
          </div>
          {profile?.status === 'rejected' && profile.rejection_reason && (
            <p className="tr-alert tr-alert-error" role="alert">دلیل رد درخواست: {profile.rejection_reason}</p>
          )}
          {problem && (
            <div className="tr-alert tr-alert-error" role="alert">
              {problem}
              <button type="button" onClick={() => setProblem('')} aria-label="بستن">
                ×
              </button>
            </div>
          )}
          {notice && (
            <p className="tr-alert tr-alert-success" role="status">
              {notice}
            </p>
          )}
          {loading ? (
            <div className="tr-skeleton" aria-busy="true" />
          ) : (
            <>
              {step === 0 && (
                <section className="tr-step">
                  <p>
                    برای پرونده حمل‌ونقل می‌توانید از هویت شرکتی موجود استفاده کنید یا شرکت جدیدی
                    بسازید.
                  </p>
                  <div className="tr-org-choices">
                    {(identities.data?.identities || [])
                      .filter(
                        (item) =>
                          item.kind === 'organization' &&
                          ['owner', 'admin'].includes(item.role || '') &&
                          item.verification_status !== 'suspended',
                      )
                      .map((item) => (
                        <label key={item.id} className="tr-org-card">
                          <input
                            type="radio"
                            name="organization"
                            value={item.id}
                            checked={effectiveSelection === item.id}
                            onChange={() => {
                              setSelection(item.id)
                              setProfile(null)
                              profileRef.current = null
                              createdOrganizationId.current = ''
                              setCompletion(null)
                              setDirty(false)
                              setProblem('')
                            }}
                          />
                          <strong>{item.label}</strong>
                          <small>{item.role === 'owner' ? 'مالک' : 'مدیر'}</small>
                        </label>
                      ))}
                    <label className="tr-org-card">
                      <input
                        type="radio"
                        name="organization"
                        value="new"
                        checked={effectiveSelection === 'new'}
                        onChange={() => {
                          setSelection('new')
                          setForm({ ...emptyForm })
                          setProfile(null)
                          profileRef.current = null
                          createdOrganizationId.current = ''
                          setCompletion(null)
                          setDirty(false)
                        }}
                      />
                      <strong>شرکت حمل‌ونقل جدید</strong>
                      <small>ایجاد هویت حقوقی جدید در همین حساب</small>
                    </label>
                  </div>
                  <p className="tr-note">
                    ایجاد حساب یا عضویت در یک شرکت به‌تنهایی مالکیت قانونی را ثابت نمی‌کند. مدرک
                    اختیار قانونی در مرحله مدارک بررسی می‌شود.
                  </p>
                </section>
              )}
              {step === 1 && (
                <section className="tr-step tr-form-grid">
                  <label className="tr-field">
                    کشور محل ثبت <em>*</em>
                    <select
                      value={form.country_id || ''}
                      onChange={(event) => {
                        update('country_id', Number(event.target.value) || null)
                        update('province_id', null)
                        update('city_id', null)
                      }}
                    >
                      <option value="">انتخاب کشور</option>
                      {countries.data?.map((country) => (
                        <option key={country.id} value={country.id}>
                          {country.name_fa}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.country_id && (
                      <small className="tr-error">{fieldErrors.country_id}</small>
                    )}
                  </label>
                  {legalFields.map((field) => (
                    <FieldInput
                      key={field.key}
                      field={field}
                      value={String(form[field.key] ?? '')}
                      error={fieldErrors[field.key]}
                      onChange={(value) => update(field.key, value)}
                    />
                  ))}
                </section>
              )}
              {step === 2 && (
                <section className="tr-step">
                  <p className="tr-note">
                    مشخصات این بخش خصوصی است و در پروفایل عمومی نمایش داده نمی‌شود.
                  </p>
                  <div className="tr-form-grid">
                    {representativeFields.map((field) => (
                      <FieldInput
                        key={field.key}
                        field={field}
                        value={String(form[field.key] ?? '')}
                        error={fieldErrors[field.key]}
                        onChange={(value) => update(field.key, value)}
                      />
                    ))}
                    <label className="tr-field">
                      رابطه با شرکت <em>*</em>
                      <select
                        value={form.representative_relationship}
                        onChange={(event) =>
                          update('representative_relationship', event.target.value)
                        }
                      >
                        <option value="">انتخاب کنید</option>
                        <option value="owner">مالک قانونی</option>
                        <option value="authorized_representative">نماینده دارای اختیار</option>
                      </select>
                      {fieldErrors.representative_relationship && (
                        <small className="tr-error">
                          {fieldErrors.representative_relationship}
                        </small>
                      )}
                    </label>
                  </div>
                </section>
              )}
              {step === 3 && (
                <section className="tr-step">
                  <div className="tr-form-grid">
                    <label className="tr-field">
                      کشور <em>*</em>
                      <select
                        value={form.country_id || ''}
                        onChange={(event) => {
                          update('country_id', Number(event.target.value) || null)
                          update('province_id', null)
                          update('city_id', null)
                        }}
                      >
                        <option value="">انتخاب کشور</option>
                        {countries.data?.map((country) => (
                          <option key={country.id} value={country.id}>
                            {country.name_fa}
                          </option>
                        ))}
                      </select>
                      {fieldErrors.country_id && (
                        <small className="tr-error">{fieldErrors.country_id}</small>
                      )}
                    </label>
                    <label className="tr-field">
                      استان <em>*</em>
                      <select
                        value={form.province_id || ''}
                        onChange={(event) => {
                          update('province_id', Number(event.target.value) || null)
                          update('city_id', null)
                        }}
                      >
                        <option value="">انتخاب استان</option>
                        {locationProvinces.data?.map((province) => (
                          <option key={province.id} value={province.id}>
                            {province.name_fa}
                          </option>
                        ))}
                      </select>
                      {fieldErrors.province_id && (
                        <small className="tr-error">{fieldErrors.province_id}</small>
                      )}
                    </label>
                    <label className="tr-field">
                      شهر <em>*</em>
                      <select
                        value={form.city_id || ''}
                        onChange={(event) => update('city_id', Number(event.target.value) || null)}
                      >
                        <option value="">انتخاب شهر</option>
                        {cities.data?.map((city) => (
                          <option key={city.id} value={city.id}>
                            {city.name_fa}
                          </option>
                        ))}
                      </select>
                      {fieldErrors.city_id && (
                        <small className="tr-error">{fieldErrors.city_id}</small>
                      )}
                    </label>
                    {contactFields.map((field) => (
                      <FieldInput
                        key={field.key}
                        field={
                          field.key === 'postal_code' && selectedCountry?.iso2 === 'IR'
                            ? { ...field, required: true }
                            : field
                        }
                        value={String(form[field.key] ?? '')}
                        error={fieldErrors[field.key]}
                        onChange={(value) => update(field.key, value)}
                      />
                    ))}
                  </div>
                </section>
              )}
              {step === 4 && (
                <section className="tr-step tr-services">
                  <MultiChoice
                    label="نوع حمل‌ونقل"
                    choices={modes.data || []}
                    selected={form.transport_type_codes}
                    onChange={(value) => update('transport_type_codes', value)}
                  />
                  {fieldErrors.transport_type_codes && (
                    <p className="tr-error">{fieldErrors.transport_type_codes}</p>
                  )}
                  <label className="tr-field">
                    محدوده فعالیت <em>*</em>
                    <select
                      value={form.activity_scope}
                      onChange={(event) => update('activity_scope', event.target.value)}
                    >
                      <option value="">انتخاب کنید</option>
                      <option value="domestic">داخلی</option>
                      <option value="international">بین‌المللی</option>
                      <option value="both">داخلی و بین‌المللی</option>
                    </select>
                  </label>
                  <MultiChoice
                    label="دسته خدمات"
                    choices={serviceCategories}
                    selected={form.service_categories}
                    onChange={(value) => update('service_categories', value)}
                  />
                  {['domestic', 'both'].includes(form.activity_scope) && (
                    <fieldset className="tr-choices">
                      <legend>
                        استان‌های تحت پوشش <em>*</em>
                      </legend>
                      <div className="tr-choice-grid">
                        {provinces.data?.map((province) => (
                          <label className="tr-choice" key={province.id}>
                            <input
                              type="checkbox"
                              checked={form.service_province_ids.includes(province.id)}
                              onChange={(event) =>
                                update(
                                  'service_province_ids',
                                  event.target.checked
                                    ? [...form.service_province_ids, province.id]
                                    : form.service_province_ids.filter((id) => id !== province.id),
                                )
                              }
                            />
                            {province.name_fa}
                          </label>
                        ))}
                      </div>
                      {fieldErrors.service_province_ids && (
                        <p className="tr-error">{fieldErrors.service_province_ids}</p>
                      )}
                    </fieldset>
                  )}
                  {['international', 'both'].includes(form.activity_scope) && (
                    <div className="tr-form-grid">
                      {(['origin_country_ids', 'destination_country_ids'] as const).map((key) => (
                        <fieldset className="tr-choices" key={key}>
                          <legend>
                            {key === 'origin_country_ids' ? 'کشورهای مبدأ' : 'کشورهای مقصد'}{' '}
                            <em>*</em>
                          </legend>
                          <div className="tr-choice-grid">
                            {countries.data?.map((country) => (
                              <label className="tr-choice" key={country.id}>
                                <input
                                  type="checkbox"
                                  checked={form[key].includes(country.id)}
                                  onChange={(event) =>
                                    update(
                                      key,
                                      event.target.checked
                                        ? [...form[key], country.id]
                                        : form[key].filter((id) => id !== country.id),
                                    )
                                  }
                                />
                                {country.name_fa}
                              </label>
                            ))}
                          </div>
                          {fieldErrors[key] && <p className="tr-error">{fieldErrors[key]}</p>}
                        </fieldset>
                      ))}
                    </div>
                  )}
                  <div className="tr-form-grid">
                    <label className="tr-field">
                      مدل بهره‌برداری ناوگان <em>*</em>
                      <select
                        value={form.fleet_model}
                        onChange={(event) => update('fleet_model', event.target.value)}
                      >
                        <option value="">انتخاب کنید</option>
                        <option value="owned">ملکی</option>
                        <option value="leased">اجاره‌ای</option>
                        <option value="contracted">پیمانکاری</option>
                        <option value="mixed">ترکیبی</option>
                      </select>
                    </label>
                    <FieldInput
                      field={{
                        key: 'fleet_capacity',
                        label: 'ظرفیت ناوگان یا عملیات',
                        required: true,
                      }}
                      value={form.fleet_capacity}
                      error={fieldErrors.fleet_capacity}
                      onChange={(value) => update('fleet_capacity', value)}
                    />
                  </div>
                  <MultiChoice
                    label="وسایل و تجهیزات"
                    choices={(vehicles.data || [])
                      .filter(
                        (item) =>
                          !item.mode_code || form.transport_type_codes.includes(item.mode_code),
                      )
                      .map((item) => ({ code: item.slug, name_fa: item.name_fa }))}
                    selected={form.vehicle_type_slugs}
                    onChange={(value) => update('vehicle_type_slugs', value)}
                  />
                  {capabilities.map(({ key, label }) => (
                    <fieldset className="tr-boolean" key={key}>
                      <legend>
                        {label} <em>*</em>
                      </legend>
                      <label>
                        <input
                          type="radio"
                          name={key}
                          checked={form[key] === true}
                          onChange={() => update(key, true)}
                        />{' '}
                        بله
                      </label>
                      <label>
                        <input
                          type="radio"
                          name={key}
                          checked={form[key] === false}
                          onChange={() => update(key, false)}
                        />{' '}
                        خیر
                      </label>
                    </fieldset>
                  ))}
                </section>
              )}
              {step === 5 && (
                <section className="tr-step">
                  <p className="tr-note">
                    لوگو، کاور و دست‌کم سه تصویر واقعی از ناوگان، تجهیزات یا محل فعالیت لازم است.
                  </p>
                  <div className="tr-media-grid">
                    {(['logo', 'cover'] as const).map((slot) => (
                      <div className="tr-media" key={slot}>
                        <strong>
                          {slot === 'logo' ? 'لوگوی رسمی شرکت' : 'تصویر کاور شرکت'} <em>*</em>
                        </strong>
                        {(localPreview[slot] ||
                          profile?.[`${slot}_url` as 'logo_url' | 'cover_url']) && (
                          <img
                            src={
                              localPreview[slot] ||
                              profile?.[`${slot}_url` as 'logo_url' | 'cover_url'] ||
                              ''
                            }
                            alt={slot === 'logo' ? 'پیش‌نمایش لوگو' : 'پیش‌نمایش کاور'}
                          />
                        )}
                        <label className="tr-upload">
                          {uploadProgress[slot]
                            ? `در حال بارگذاری ${uploadProgress[slot]}٪`
                            : profile?.[`${slot}_url` as 'logo_url' | 'cover_url']
                              ? 'جایگزینی تصویر'
                              : 'انتخاب تصویر'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(event) => void upload(slot, event)}
                          />
                        </label>
                        {profile?.[`${slot}_url` as 'logo_url' | 'cover_url'] && (
                          <button
                            type="button"
                            className="tr-remove"
                            disabled={busy}
                            onClick={() => void deleteMedia(slot)}
                          >
                            حذف تصویر
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {profile ? (
                    <TransportationGalleryManager companyId={profile.id} />
                  ) : (
                    <p className="tr-note">
                      برای بارگذاری گالری ابتدا نام شرکت را در مرحله اطلاعات حقوقی ذخیره کنید.
                    </p>
                  )}
                </section>
              )}
              {step === 6 && (
                <section className="tr-step">
                  <p className="tr-note">
                    مدارک در فضای خصوصی نگهداری می‌شوند و تنها اعضای مجاز و مدیران بررسی‌کننده به
                    آن‌ها دسترسی دارند.
                  </p>
                  <div className="tr-document-grid">
                    {(['mobile', 'email'] as const).map((kind) => (
                      <div className="tr-document" key={kind}>
                        <strong>
                          {kind === 'mobile' ? 'تأیید موبایل نماینده' : 'تأیید ایمیل رسمی'}
                        </strong>
                        <span>
                          {(
                            kind === 'mobile'
                              ? profile?.representative_mobile_verified
                              : profile?.official_email_verified
                          )
                            ? 'تأییدشده'
                            : 'تأیید نشده'}
                        </span>
                        <button
                          type="button"
                          className="tr-upload"
                          disabled={busy || !profile}
                          onClick={() => void verifyContact(kind, 'request')}
                        >
                          دریافت کد تأیید
                        </button>
                        <label className="tr-field">
                          کد تأیید
                          <input
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            value={kind === 'mobile' ? mobileCode : emailCode}
                            onChange={(event) =>
                              kind === 'mobile'
                                ? setMobileCode(event.target.value)
                                : setEmailCode(event.target.value)
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="tr-secondary"
                          disabled={busy || !(kind === 'mobile' ? mobileCode : emailCode)}
                          onClick={() => void verifyContact(kind, 'confirm')}
                        >
                          تأیید کد
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="tr-document-grid">
                    {requiredDocuments.map(({ type, label }) => {
                      const existing = documents.find((doc) => doc.document_type === type)
                      return (
                        <div className="tr-document" key={type}>
                          <strong>
                            {label} <em>*</em>
                          </strong>
                          <span>
                            {existing
                              ? existing.review_status === 'rejected'
                                ? 'رد شده'
                                : 'بارگذاری شده'
                              : 'بارگذاری نشده'}
                          </span>
                          {existing?.rejection_reason && (
                            <p className="tr-error">{existing.rejection_reason}</p>
                          )}
                          <label className="tr-upload">
                            {uploadProgress[type]
                              ? `در حال بارگذاری ${uploadProgress[type]}٪`
                              : existing
                                ? 'جایگزینی مدرک'
                                : 'انتخاب فایل'}
                            <input
                              type="file"
                              accept="application/pdf,image/jpeg,image/png,image/webp"
                              onChange={(event) => void upload(type, event, type)}
                            />
                          </label>
                          {existing && (
                            <a
                              href={`/api${base}/my-profile/documents/${existing.id}/file/`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              مشاهده مدرک
                            </a>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}
              {step === 7 && (
                <section className="tr-step">
                  <div className="tr-review">
                    <div>
                      <h3>اطلاعات پرونده</h3>
                      <dl>
                        <dt>شرکت</dt>
                        <dd>{form.name || '—'}</dd>
                        <dt>شناسه ملی</dt>
                        <dd dir="ltr">{form.national_id || '—'}</dd>
                        <dt>نماینده</dt>
                        <dd>
                          {[form.representative_first_name, form.representative_last_name]
                            .filter(Boolean)
                            .join(' ') || '—'}
                        </dd>
                        <dt>ایمیل رسمی</dt>
                        <dd dir="ltr">{form.email || '—'}</dd>
                        <dt>وضعیت</dt>
                        <dd>{profile?.status || 'پیش‌نویس'}</dd>
                      </dl>
                    </div>
                    <div>
                      <h3>موارد باقی‌مانده</h3>
                      {completion?.missing.length ? (
                        <ul className="tr-missing">
                          {completion.missing.map((item) => (
                            <li key={item}>{labels[item] || item}</li>
                          ))}
                        </ul>
                      ) : (
                        <p>همه بخش‌های ضروری تکمیل شده‌اند.</p>
                      )}
                    </div>
                  </div>
                  <p className="tr-note">
                    ثبت نهایی، درخواست را برای بررسی مدیر ارسال می‌کند. انتشار عمومی تنها پس از
                    تأیید انجام می‌شود.
                  </p>
                </section>
              )}
            </>
          )}
          <footer className="tr-actions">
            <button
              type="button"
              className="tr-secondary"
              disabled={busy || step === 0}
              onClick={() => setStep((current) => Math.max(0, current - 1))}
            >
              مرحله قبل
            </button>
            <span>
              {busy ? 'در حال ذخیره…' : dirty ? 'ذخیره خودکار در انتظار است' : 'اطلاعات ذخیره شده'}
            </span>
            {step < steps.length - 1 ? (
              <button
                type="button"
                className="tr-primary"
                disabled={busy}
                onClick={() => void next()}
              >
                ادامه <BusinessIcon name="arrow-left" />
              </button>
            ) : (
              <button
                type="submit"
                className="tr-primary"
                disabled={busy || !completion?.can_submit || profile?.status === 'pending_review' || profile?.status === 'suspended'}
              >
                ارسال برای بررسی <BusinessIcon name="arrow-left" />
              </button>
            )}
          </footer>
        </form>
      </div>
    </main>
  )
}
