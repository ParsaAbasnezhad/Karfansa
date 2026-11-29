/** Resolve the native Django Admin Control Center URL. Never put credentials in the URL. */
export function controlCenterOrigin(): string {
  const configured = String(import.meta.env.VITE_DJANGO_ADMIN_URL ?? '')
    .trim()
    .replace(/\/$/, '')
  if (configured) return configured
  if (import.meta.env.DEV) return 'http://127.0.0.1:8000/admin'
  return 'https://karfansa.ir/admin'
}

/** Open Django Admin; server-side staff checks remain authoritative. */
export function openControlCenter(): void {
  window.open(`${controlCenterOrigin()}/`, '_blank', 'noopener,noreferrer')
}
