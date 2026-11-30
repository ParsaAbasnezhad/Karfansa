import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@/features/home/icons'
import type { TransportCompanyImage } from './types'
import './fleet-gallery.css'

const MAX_PUBLIC_IMAGES = 3

export function FleetGallery({ images }: { images: TransportCompanyImage[] }) {
  const previews = images.slice(0, MAX_PUBLIC_IMAGES)
  const [active, setActive] = useState<number | null>(null)
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set())
  const closeRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const touchStartX = useRef<number | null>(null)
  const openIndex = active !== null && active < images.length ? active : null
  const open = openIndex !== null

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActive(null)
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setActive((current) => (current === null ? null : (current + 1) % images.length))
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        setActive((current) =>
          current === null ? null : (current - 1 + images.length) % images.length,
        )
      }
      if (event.key === 'Tab') {
        const buttons = Array.from(
          document.querySelectorAll<HTMLButtonElement>('.txg-lightbox button:not([disabled])'),
        )
        if (!buttons.length) return
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown)
      openerRef.current?.focus()
    }
  }, [open, images.length])

  if (!previews.length) return null

  const go = (delta: number) => {
    setActive((current) => {
      const base = current !== null && current < images.length ? current : 0
      return (base + delta + images.length) % images.length
    })
  }

  const markFailed = (id: string) => {
    setFailedImages((current) => new Set(current).add(id))
  }

  return (
    <>
      <div className="tx-gallery txg-gallery" data-count={previews.length}>
        {previews.map((image, index) => (
          <button
            className="txg-tile"
            type="button"
            key={image.id}
            aria-label={`نمایش تصویر ${index + 1} از ${images.length}${image.alt_text ? `: ${image.alt_text}` : ''}`}
            onClick={(event) => {
              openerRef.current = event.currentTarget
              setActive(index)
            }}
          >
            {failedImages.has(image.id) ? (
              <span className="txg-image-fallback" aria-hidden="true">
                <Icon name="box" />
                تصویر در دسترس نیست
              </span>
            ) : (
              <img
                src={image.image}
                alt={image.alt_text || `تصویر ناوگان و تجهیزات ${index + 1}`}
                loading="lazy"
                decoding="async"
                width={960}
                height={640}
                onError={() => markFailed(image.id)}
              />
            )}
            {index === 0 && (
              <span className="txg-view" aria-hidden="true">
                <Icon name="search" />
                {images.length > 1 ? 'مشاهده تصاویر' : 'مشاهده تصویر'}
              </span>
            )}
            {images.length > 1 && (
              <span className="txg-number" aria-hidden="true">{index + 1} / {images.length}</span>
            )}
          </button>
        ))}
      </div>
      {openIndex !== null && createPortal(
        <div
          className="txg-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActive(null)
          }}
        >
          <div
            className="txg-lightbox"
            role="dialog"
            aria-modal="true"
            aria-label="نمایش تصاویر ناوگان و تجهیزات"
            onTouchStart={(event) => {
              touchStartX.current = event.changedTouches[0]?.clientX ?? null
            }}
            onTouchEnd={(event) => {
              const start = touchStartX.current
              const end = event.changedTouches[0]?.clientX
              touchStartX.current = null
              if (start == null || end == null || images.length < 2) return
              const delta = end - start
              if (Math.abs(delta) < 48) return
              go(delta > 0 ? -1 : 1)
            }}
          >
            <div className="txg-lightbox-toolbar">
              <span>
                {openIndex + 1} از {images.length}
              </span>
              <button
                ref={closeRef}
                type="button"
                aria-label="بستن تصویر"
                onClick={() => setActive(null)}
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="txg-lightbox-media">
              {failedImages.has(images[openIndex].id) ? (
                <span className="txg-image-fallback" role="status">
                  <Icon name="box" />
                  تصویر در دسترس نیست
                </span>
              ) : (
                <img
                  key={images[openIndex].id}
                  src={images[openIndex].image}
                  alt={images[openIndex].alt_text || `تصویر ناوگان و تجهیزات ${openIndex + 1}`}
                  decoding="async"
                  width={1280}
                  height={960}
                  onError={() => markFailed(images[openIndex].id)}
                />
              )}
            </div>
            <div className="txg-lightbox-footer">
              <p>{images[openIndex].alt_text || 'تصاویر شرکت'}</p>
              {images.length > 1 && (
                <div className="txg-lightbox-nav">
                  <button type="button" aria-label="تصویر قبلی" onClick={() => go(-1)}>
                    <Icon name="chev-r" />
                  </button>
                  <button type="button" aria-label="تصویر بعدی" onClick={() => go(1)}>
                    <Icon name="chev-l" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
