import { api } from './client'

export type TransportGalleryImage = {
  id: string
  image_url: string
  alt_text: string
  sort_order: number
  review_status: 'pending' | 'approved' | 'rejected'
}

export type TransportGallery = {
  items: TransportGalleryImage[]
  permissions: { upload: boolean; replace: boolean; delete: boolean; approve: boolean; reject: boolean }
}

const base = (companyId: string) => `/resources/transportation.transportcompany/${encodeURIComponent(companyId)}/gallery`
const item = (companyId: string, imageId: string) => `${base(companyId)}/${encodeURIComponent(imageId)}`

export const transportGalleryApi = {
  list: (companyId: string, signal?: AbortSignal) => api<TransportGallery>(base(companyId), { signal }),
  upload: (companyId: string, file: File, altText: string) => {
    const body = new FormData()
    body.append('upload', file)
    body.append('alt_text', altText)
    return api<TransportGalleryImage>(base(companyId), { method: 'POST', body })
  },
  replace: (companyId: string, imageId: string, file: File) => {
    const body = new FormData()
    body.append('upload', file)
    return api<TransportGalleryImage>(`${item(companyId, imageId)}/replace`, { method: 'POST', body })
  },
  describe: (companyId: string, imageId: string, altText: string) =>
    api<TransportGalleryImage>(item(companyId, imageId), { method: 'PATCH', body: { alt_text: altText } }),
  moderate: (companyId: string, imageId: string, status: 'approved' | 'rejected') =>
    api<TransportGalleryImage>(`${item(companyId, imageId)}/moderate`, { method: 'POST', body: { status } }),
  reorder: (companyId: string, imageIds: string[]) =>
    api<TransportGallery>(`${base(companyId)}/reorder`, { method: 'POST', body: { image_ids: imageIds } }),
  remove: (companyId: string, imageId: string) => api<{ deleted: boolean }>(item(companyId, imageId), { method: 'DELETE' }),
}
