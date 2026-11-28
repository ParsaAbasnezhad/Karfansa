import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ImagePlus, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { transportGalleryApi, type TransportGalleryImage } from '@/api/transportGallery'
import { Button, Card, ConfirmDialog, EmptyState, ErrorState, Input, Loading } from '@/components/ui'
import { useToast } from '@/components/ToastProvider'

const MAX_BYTES = 5 * 1024 * 1024
const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

function validate(file: File): string | null {
  if (!allowedTypes.has(file.type)) return 'فقط تصویر JPEG، PNG یا WebP پذیرفته می‌شود.'
  if (file.size > MAX_BYTES) return 'حجم هر تصویر باید حداکثر ۵ مگابایت باشد.'
  return null
}

function statusLabel(status: TransportGalleryImage['review_status']) {
  return status === 'approved' ? 'تأییدشده' : status === 'rejected' ? 'ردشده' : 'در انتظار بررسی'
}

export function TransportGalleryAdmin({ companyId }: { companyId: string }) {
  const notify = useToast()
  const client = useQueryClient()
  const key = ['transport-gallery-admin', companyId]
  const gallery = useQuery({ queryKey: key, queryFn: ({ signal }) => transportGalleryApi.list(companyId, signal) })
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [draftAlt, setDraftAlt] = useState<Record<string, string>>({})

  const refresh = () => { void client.invalidateQueries({ queryKey: key }) }
  const failed = (error: unknown) => notify(error instanceof Error ? error.message : 'عملیات انجام نشد.', 'error')
  const upload = useMutation({ mutationFn: (file: File) => transportGalleryApi.upload(companyId, file, ''), onSuccess: () => { refresh(); notify('تصویر بارگذاری شد و در انتظار بررسی است.') }, onError: failed })
  const replace = useMutation({ mutationFn: ({ id, file }: { id: string; file: File }) => transportGalleryApi.replace(companyId, id, file), onSuccess: () => { refresh(); notify('تصویر جایگزین شد و در انتظار بررسی است.') }, onError: failed })
  const describe = useMutation({ mutationFn: ({ id, text }: { id: string; text: string }) => transportGalleryApi.describe(companyId, id, text), onSuccess: () => { refresh(); notify('توضیح تصویر ذخیره شد.') }, onError: failed })
  const moderate = useMutation({ mutationFn: ({ id, status }: { id: string; status: 'approved' | 'rejected' }) => transportGalleryApi.moderate(companyId, id, status), onSuccess: () => { refresh(); notify('وضعیت انتشار تصویر ثبت شد.') }, onError: failed })
  const reorder = useMutation({ mutationFn: (ids: string[]) => transportGalleryApi.reorder(companyId, ids), onSuccess: refresh, onError: failed })
  const remove = useMutation({ mutationFn: (id: string) => transportGalleryApi.remove(companyId, id), onSuccess: () => { setPendingDelete(null); refresh(); notify('تصویر حذف شد.') }, onError: failed })

  function chosen(file: File | undefined, imageId?: string) {
    if (!file) return
    const error = validate(file)
    setUploadError(error ?? '')
    if (error) return
    if (imageId) replace.mutate({ id: imageId, file })
    else upload.mutate(file)
  }

  const images = gallery.data?.items ?? []
  const permissions = gallery.data?.permissions
  const busy = upload.isPending || replace.isPending || reorder.isPending || remove.isPending

  function move(id: string, delta: number) {
    const ids = images.map((image) => image.id)
    const index = ids.indexOf(id)
    const next = index + delta
    if (next < 0 || next >= ids.length) return
    ;[ids[index], ids[next]] = [ids[next], ids[index]]
    reorder.mutate(ids)
  }

  return <Card className="detail-card transport-admin-gallery">
    <div className="section-head"><h2>ناوگان و تجهیزات حمل‌ونقل</h2><span>{images.length} از ۳ تصویر</span></div>
    {gallery.isPending ? <Loading label="در حال دریافت تصاویر…" /> : gallery.isError ? <ErrorState error={gallery.error} retry={() => void gallery.refetch()} /> : <>
      {images.length === 0 && <EmptyState title="هنوز تصویری ثبت نشده است" detail="تصاویر بارگذاری‌شده پس از تأیید در نمای عمومی شرکت نمایش داده می‌شوند." />}
      {images.length > 0 && <div className="transport-admin-images">{images.map((image, index) => <article className="transport-admin-image" key={image.id}>
        <img src={image.image_url} alt={image.alt_text || 'تصویر ناوگان و تجهیزات'} loading="lazy" />
        <div className="transport-admin-image-body">
          <span className={`transport-admin-status status-${image.review_status}`}>{statusLabel(image.review_status)}</span>
          <label className="form-field"><span>توضیح تصویر</span><Input maxLength={160} value={draftAlt[image.id] ?? image.alt_text} onChange={(event) => setDraftAlt((draft) => ({ ...draft, [image.id]: event.target.value }))} disabled={!permissions?.replace} /></label>
          <div className="transport-admin-actions">
            {permissions?.replace && <Button variant="secondary" disabled={describe.isPending || (draftAlt[image.id] ?? image.alt_text) === image.alt_text} onClick={() => describe.mutate({ id: image.id, text: draftAlt[image.id] ?? image.alt_text })}>ذخیره توضیح</Button>}
            {permissions?.replace && <label className="button button-secondary file-upload-control"><Upload size={15} /> جایگزینی<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { chosen(event.target.files?.[0], image.id); event.target.value = '' }} /></label>}
            {permissions?.replace && <Button variant="secondary" aria-label="جابجایی به راست" title="جابجایی به راست" disabled={busy || index === 0} onClick={() => move(image.id, -1)}><ArrowRight size={15} /></Button>}
            {permissions?.replace && <Button variant="secondary" aria-label="جابجایی به چپ" title="جابجایی به چپ" disabled={busy || index === images.length - 1} onClick={() => move(image.id, 1)}><ArrowLeft size={15} /></Button>}
            {permissions?.delete && <Button variant="danger" disabled={busy} onClick={() => setPendingDelete(image.id)} aria-label="حذف تصویر"><Trash2 size={15} /></Button>}
          </div>
          {(permissions?.approve || permissions?.reject) && <div className="transport-admin-actions">{permissions?.approve && <Button variant="secondary" disabled={moderate.isPending || image.review_status === 'approved'} onClick={() => moderate.mutate({ id: image.id, status: 'approved' })}>تأیید انتشار</Button>}{permissions?.reject && <Button variant="danger" disabled={moderate.isPending || image.review_status === 'rejected'} onClick={() => moderate.mutate({ id: image.id, status: 'rejected' })}>رد تصویر</Button>}</div>}
        </div>
      </article>)}</div>}
      {permissions?.upload && images.length < 3 && <label className="transport-admin-add"><ImagePlus size={20} /><span>افزودن تصویر ناوگان</span><small>JPEG، PNG یا WebP · حداکثر ۵ مگابایت</small><input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { chosen(event.target.files?.[0]); event.target.value = '' }} /></label>}
      {uploadError && <p className="transport-admin-error" role="alert">{uploadError}</p>}
    </>}
    <ConfirmDialog open={pendingDelete !== null} onOpenChange={(open) => { if (!open) setPendingDelete(null) }} title="حذف تصویر ناوگان" description="این تصویر از گالری شرکت حذف می‌شود و این اقدام در تاریخچه مدیریتی ثبت می‌شود." confirmLabel="حذف تصویر" onConfirm={() => { if (pendingDelete) remove.mutate(pendingDelete) }} busy={remove.isPending} danger />
  </Card>
}
