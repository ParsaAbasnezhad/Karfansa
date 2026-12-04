// Thin fetch wrapper for the Django API.
// - Base path from VITE_API_BASE (default /api).
// - Sends Django's CSRF token on POST.
// - With VITE_USE_MOCK=true it answers from built-in sample data instead (no backend needed).

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body?: unknown) {
    super(fallbackMessage(status, body))
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

export type QueryParams = Record<string, string | number | boolean | undefined | null>

const apiBase = (): string => String(import.meta.env.VITE_API_BASE ?? '/api').replace(/\/$/, '')

function fallbackMessage(status: number, body: unknown): string {
  const envelope = body as { error?: { message?: string } } | null
  if (envelope?.error?.message) return envelope.error.message
  if (status === 0) return 'ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.'
  if (status === 400 || status === 422) return 'اطلاعات واردشده معتبر نیست. بخش‌های فرم را بررسی کنید.'
  if (status === 401) return 'نشست شما پایان یافته است. دوباره وارد حساب خود شوید.'
  if (status === 404) return 'مورد درخواست‌شده پیدا نشد.'
  if (status === 403) return 'دسترسی لازم برای انجام این کار را ندارید.'
  if (status === 409) return 'این تغییر با وضعیت فعلی سازگار نیست. اطلاعات را تازه‌سازی و دوباره تلاش کنید.'
  if (status === 429) return 'تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید.'
  if (status >= 500) return 'سرویس موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.'
  return `درخواست انجام نشد (${status}). اطلاعات واردشده را بررسی کنید.`
}

export const isMockMode = (): boolean => String(import.meta.env.VITE_USE_MOCK || 'false') === 'true'

export function toQueryString(params?: QueryParams): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

/** Django sets the csrftoken cookie; POST requests must send it back in X-CSRFToken. */
function csrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/)
  return match?.[1] ? decodeURIComponent(match[1]) : ''
}

let csrfRequest: Promise<string> | null = null

async function getCsrfToken(): Promise<string> {
  const existingToken = csrfToken()
  if (existingToken) return existingToken

  if (!csrfRequest) {
    csrfRequest = (async () => {
      const res = await fetch(`${apiBase()}/v1/auth/csrf`, {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin',
      })
      let data: unknown = null
      try {
        data = await res.json()
      } catch {
        // empty or non-JSON body
      }
      if (!res.ok)
        throw new ApiError(
          res.status,
          data ?? { error: { message: fallbackMessage(res.status, data) } },
        )

      const token = csrfToken() || (data as { message?: string } | null)?.message || ''
      if (!token) throw new Error('CSRF token was not returned by the API.')
      return token
    })().finally(() => {
      csrfRequest = null
    })
  }
  return csrfRequest
}

export async function apiGet<T>(
  path: string,
  params?: QueryParams,
  signal?: AbortSignal,
): Promise<T> {
  if (isMockMode()) {
    const { mockGet } = await import('./mock-api')
    return mockGet<T>(path, params)
  }
  const res = await fetch(`${apiBase()}${path}${toQueryString(params)}`, {
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  if (isMockMode()) {
    const { mockPost } = await import('./mock-api')
    return mockPost<T>(path, body)
  }
  const token = await getCsrfToken()
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRFToken': token,
    },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    // empty or non-JSON body
  }
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const token = await getCsrfToken()
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRFToken': token,
    },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  const token = await getCsrfToken()
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRFToken': token,
    },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}

export async function apiPostForm<T>(path: string, form: FormData): Promise<T> {
  if (isMockMode()) {
    const { mockPost } = await import('./mock-api')
    const body = Object.fromEntries(form.entries())
    return mockPost<T>(path, body)
  }
  const token = await getCsrfToken()
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRFToken': token },
    credentials: 'same-origin',
    body: form,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}

/** Multipart requests use XHR only when upload progress is needed. */
export async function apiSendFormWithProgress<T>(
  path: string,
  method: 'POST' | 'PUT',
  form: FormData,
  onProgress: (percent: number) => void,
): Promise<T> {
  if (isMockMode()) {
    const { mockPost } = await import('./mock-api')
    onProgress(100)
    return mockPost<T>(path, Object.fromEntries(form.entries()))
  }
  const token = await getCsrfToken()
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, `${apiBase()}${path}`)
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.setRequestHeader('X-CSRFToken', token)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0)
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
    }
    xhr.onload = () => {
      let data: unknown = null
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null
      } catch {
        // Empty or non-JSON response.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100)
        resolve(data as T)
      } else {
        reject(
          new ApiError(
            xhr.status,
            data ?? { error: { message: fallbackMessage(xhr.status, data) } },
          ),
        )
      }
    }
    xhr.onerror = () =>
      reject(new ApiError(0, { error: { message: 'ارتباط با سرویس برقرار نشد.' } }))
    xhr.onabort = () => reject(new ApiError(0, { error: { message: 'بارگذاری لغو شد.' } }))
    xhr.send(form)
  })
}

export async function apiUpload<T>(
  path: string,
  file: File,
  fields: Record<string, string> = {},
): Promise<T> {
  const token = await getCsrfToken()
  const form = new FormData()
  form.set('file', file)
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-CSRFToken': token },
    credentials: 'same-origin',
    body: form,
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}

export async function apiDelete<T>(path: string): Promise<T> {
  const token = await getCsrfToken()
  const res = await fetch(`${apiBase()}${path}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json', 'X-CSRFToken': token },
    credentials: 'same-origin',
  })
  const data = await res.json().catch(() => null)
  if (!res.ok)
    throw new ApiError(
      res.status,
      data ?? { error: { message: fallbackMessage(res.status, data) } },
    )
  return data as T
}
