import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import {
  ApiError,
  apiDelete,
  apiGet,
  apiPatch,
  apiPost,
  apiSendFormWithProgress,
} from '@/lib/api-client'
import { formatNumber } from '@/lib/format'
import { BusinessIcon } from './BusinessIcons'
import './transportation-gallery-manager.css'

const galleryPath = '/v1/transport-companies/my-gallery/'
const maxImageSize = 5 * 1024 * 1024
const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

export type ManagedFleetImage = {
  id: string
  image: string
  alt_text: string
  sort_order: number
  review_status: string
}

type GalleryResponse = {
  company_id: string
  can_manage: boolean
  images: ManagedFleetImage[]
}

function errorMessage(cause: unknown) {
  return cause instanceof ApiError ? cause.message : 'ارتباط با سرویس برقرار نشد. دوباره تلاش کنید.'
}

async function imageDimensions(file: File): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    const dimensions = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return dimensions
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('تصویر خوانده نشد. فایل دیگری انتخاب کنید.'))
    }
    image.src = url
  })
}

async function validateFleetImage(file: File): Promise<string> {
  if (!acceptedTypes.has(file.type)) return 'فقط فایل‌های JPEG، PNG و WebP پذیرفته می‌شوند.'
  if (file.size > maxImageSize) return 'حجم هر تصویر باید حداکثر ۵ مگابایت باشد.'
  if (!file.size) return 'فایل تصویر خالی است.'
  try {
    const { width, height } = await imageDimensions(file)
    if (!width || !height) return 'فایل تصویر معتبر نیست.'
    if (width > 12000 || height > 12000 || width * height > 40_000_000)
      return 'ابعاد تصویر بیش از حد مجاز است.'
  } catch {
    return 'فایل تصویر خراب یا نامعتبر است.'
  }
  return ''
}

function FleetImageCard({
  image,
  position,
  count,
  busy,
  onReplace,
  onDelete,
  onMove,
  onSaveDescription,
}: {
  image: ManagedFleetImage
  position: number
  count: number
  busy: boolean
  onReplace: (id: string) => void
  onDelete: (id: string) => void
  onMove: (position: number, direction: -1 | 1) => void
  onSaveDescription: (id: string, description: string) => void
}) {
  const [description, setDescription] = useState(image.alt_text)
  const changed = description.trim() !== image.alt_text
  return (
    <article className="bos-fleet-card">
      <div className="bos-fleet-image-wrap">
        <img
          src={image.image}
          alt={image.alt_text || `تصویر ناوگان ${position + 1}`}
          loading="lazy"
        />
        {image.review_status !== 'approved' && (
          <span className="bos-fleet-review">
            {image.review_status === 'rejected' ? 'رد شده' : 'در انتظار بررسی'}
          </span>
        )}
      </div>
      <div className="bos-fleet-card-body">
        <label>
          توضیح تصویر
          <input
            value={description}
            maxLength={160}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="مثلاً کامیون‌های شرکت در پایانه"
          />
        </label>
        <div className="bos-fleet-card-actions">
          <button
            type="button"
            disabled={busy || !changed}
            onClick={() => onSaveDescription(image.id, description.trim())}
          >
            ذخیره توضیح
          </button>
          <button type="button" disabled={busy} onClick={() => onReplace(image.id)}>
            جایگزینی
          </button>
          <button
            type="button"
            className="is-danger"
            disabled={busy}
            onClick={() => onDelete(image.id)}
          >
            حذف
          </button>
        </div>
        {count > 1 && (
          <div className="bos-fleet-order" aria-label={`ترتیب تصویر ${position + 1}`}>
            <button
              type="button"
              disabled={busy || position === 0}
              onClick={() => onMove(position, -1)}
              aria-label={`انتقال تصویر ${position + 1} به ابتدا`}
            >
              ↑
            </button>
            <span>تصویر {formatNumber(position + 1)}</span>
            <button
              type="button"
              disabled={busy || position === count - 1}
              onClick={() => onMove(position, 1)}
              aria-label={`انتقال تصویر ${position + 1} به انتها`}
            >
              ↓
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

export function TransportationGalleryManager({ companyId }: { companyId: string }) {
  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const [targetId, setTargetId] = useState<string | null>(null)
  const [candidate, setCandidate] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [description, setDescription] = useState('')
  const [progress, setProgress] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const queryKey = ['business', 'transport-gallery', companyId]
  const gallery = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiGet<GalleryResponse>(galleryPath, undefined, signal),
  })

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview)
    }
  }, [preview])

  const clearCandidate = () => {
    setCandidate(null)
    setPreview('')
    setDescription('')
    setTargetId(null)
    setProgress(0)
    if (inputRef.current) inputRef.current.value = ''
  }

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey })
  }
  const upload = useMutation({
    mutationFn: async () => {
      if (!candidate) throw new Error('تصویری انتخاب نشده است.')
      const form = new FormData()
      form.set('upload', candidate)
      form.set('alt_text', description.trim())
      return apiSendFormWithProgress(
        targetId ? `${galleryPath}${targetId}/replace/` : galleryPath,
        'POST',
        form,
        setProgress,
      )
    },
    onSuccess: async () => {
      setProblem('')
      setNotice(targetId ? 'تصویر جایگزین شد و برای بررسی ارسال شد.' : 'تصویر برای بررسی ارسال شد.')
      clearCandidate()
      await refresh()
    },
    onError: (cause) =>
      setProblem(
        cause instanceof Error && !(cause instanceof ApiError)
          ? cause.message
          : errorMessage(cause),
      ),
  })
  const remove = useMutation({
    mutationFn: (id: string) => apiDelete(`${galleryPath}${id}/`),
    onSuccess: async () => {
      setProblem('')
      setNotice('تصویر حذف شد.')
      await refresh()
    },
    onError: (cause) => setProblem(errorMessage(cause)),
  })
  const saveDescription = useMutation({
    mutationFn: ({ id, altText }: { id: string; altText: string }) =>
      apiPatch(`${galleryPath}${id}/`, { alt_text: altText }),
    onSuccess: async () => {
      setProblem('')
      setNotice('توضیح تصویر ذخیره شد.')
      await refresh()
    },
    onError: (cause) => setProblem(errorMessage(cause)),
  })
  const reorder = useMutation({
    mutationFn: (imageIds: string[]) => apiPost(`${galleryPath}reorder/`, { image_ids: imageIds }),
    onSuccess: async () => {
      setProblem('')
      setNotice('ترتیب تصاویر ذخیره شد.')
      await refresh()
    },
    onError: (cause) => setProblem(errorMessage(cause)),
  })

  const selectFile = async (file: File | undefined, replacing: string | null) => {
    if (!file) return
    setProblem('')
    const validation = await validateFleetImage(file)
    if (validation) {
      setProblem(validation)
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    setTargetId(replacing)
    setCandidate(file)
    setPreview(URL.createObjectURL(file))
    setDescription(
      replacing ? (gallery.data?.images.find((item) => item.id === replacing)?.alt_text ?? '') : '',
    )
    setNotice('')
  }
  const openPicker = (id: string | null) => {
    setTargetId(id)
    inputRef.current?.click()
  }
  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault()
    setDragging(false)
    if (busy || images.length >= 3) return
    void selectFile(event.dataTransfer.files[0], null)
  }
  const images = [...(gallery.data?.images ?? [])].sort(
    (a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id),
  )
  const busy =
    upload.isPending || remove.isPending || saveDescription.isPending || reorder.isPending
  const move = (position: number, direction: -1 | 1) => {
    const ids = images.map((item) => item.id)
    const next = position + direction
    ;[ids[position], ids[next]] = [ids[next], ids[position]]
    reorder.mutate(ids)
  }
  const confirmDelete = (id: string) => {
    if (window.confirm('این تصویر حذف شود؟')) remove.mutate(id)
  }

  if (gallery.isLoading)
    return (
      <section className="bos-panel bos-fleet-manager" aria-busy="true">
        <div className="bos-skeleton bos-row-skeleton" />
      </section>
    )
  if (gallery.isError)
    return (
      <section className="bos-panel bos-fleet-manager">
        <h2>مدیریت تصاویر ناوگان و تجهیزات</h2>
        <p className="bos-error" role="alert">
          دریافت تصاویر انجام نشد.
        </p>
        <button className="bos-small-primary" type="button" onClick={() => void gallery.refetch()}>
          تلاش دوباره
        </button>
      </section>
    )
  if (!gallery.data?.can_manage || gallery.data.company_id !== companyId) return null

  return (
    <section className="bos-panel bos-fleet-manager">
      <div className="bos-fleet-header">
        <div>
          <span className="bos-eyebrow">پروفایل حمل‌ونقل</span>
          <h2>مدیریت تصاویر ناوگان و تجهیزات</h2>
          <p>تا سه تصویر واقعی از ناوگان، ماشین‌آلات یا تجهیزات شرکت بارگذاری کنید.</p>
        </div>
        <strong>{formatNumber(images.length)} از ۳ تصویر</strong>
      </div>
      {notice && (
        <p className="biz-success" role="status">
          {notice}
        </p>
      )}
      {problem && (
        <p className="biz-error" role="alert">
          {problem}
        </p>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="bos-fleet-file-input"
        aria-label="انتخاب تصویر ناوگان"
        onChange={(event) => void selectFile(event.target.files?.[0], targetId)}
      />
      <div className="bos-fleet-grid">
        {images.map((image, index) => (
          <FleetImageCard
            key={`${image.id}:${image.alt_text}`}
            image={image}
            position={index}
            count={images.length}
            busy={busy}
            onReplace={openPicker}
            onDelete={confirmDelete}
            onMove={move}
            onSaveDescription={(id, altText) => saveDescription.mutate({ id, altText })}
          />
        ))}
        {Array.from({ length: 3 - images.length }, (_, index) => (
          <button
            key={`empty-${index}`}
            className={`bos-fleet-slot${dragging ? ' is-dragging' : ''}`}
            type="button"
            disabled={busy}
            onClick={() => openPicker(null)}
            onDragOver={(event) => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <BusinessIcon name="plus" />
            <strong>افزودن تصویر</strong>
            <small>انتخاب یا کشیدن فایل · حداکثر ۵ مگابایت</small>
          </button>
        ))}
      </div>
      {candidate && (
        <div className="bos-fleet-upload" aria-label="پیش‌نمایش بارگذاری">
          <img src={preview} alt="پیش‌نمایش تصویر انتخاب‌شده" />
          <div>
            <strong>{targetId ? 'جایگزینی تصویر' : 'تصویر جدید'}</strong>
            <span>{candidate.name}</span>
            <label>
              توضیح اختیاری تصویر
              <input
                value={description}
                maxLength={160}
                disabled={busy}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            {upload.isPending && (
              <div
                className="bos-fleet-progress"
                role="progressbar"
                aria-label="پیشرفت بارگذاری"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span style={{ width: `${progress}%` }} />
              </div>
            )}
            <div className="bos-fleet-upload-actions">
              <button
                className="bos-small-primary"
                type="button"
                disabled={busy}
                onClick={() => upload.mutate()}
              >
                {upload.isPending ? `در حال بارگذاری ${formatNumber(progress)}٪` : 'بارگذاری تصویر'}
              </button>
              <button type="button" disabled={busy} onClick={clearCandidate}>
                انصراف
              </button>
            </div>
          </div>
        </div>
      )}
      <p className="bos-fleet-help">
        فرمت‌های مجاز: JPEG، PNG و WebP. تصاویر پس از بررسی در پروفایل عمومی نمایش داده می‌شوند.
      </p>
    </section>
  )
}
