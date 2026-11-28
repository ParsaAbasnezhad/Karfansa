import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/features/home/icons'
import type { TransportCompanyImage } from './types'

export function FleetGallery({ images }: { images: TransportCompanyImage[] }) {
  const [active, setActive] = useState<number | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const open = active !== null

  useEffect(() => {
    if (active !== null && active >= images.length) setActive(null)
  }, [active, images.length])

  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActive(null)
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setActive((current) => current === null ? null : (current + 1) % images.length)
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        setActive((current) => current === null ? null : (current - 1 + images.length) % images.length)
      }
      if (event.key === 'Tab') {
        const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tx-lightbox button:not([disabled])'))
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

  if (!images.length) return null

  return (
    <>
      <div className="tx-gallery" data-count={Math.min(images.length, 3)}>
        {images.map((image, index) => (
          <button
            className="tx-gallery-item"
            type="button"
            key={image.id}
            aria-label={`نمایش تصویر ${index + 1} از ${images.length}${image.alt_text ? `: ${image.alt_text}` : ''}`}
            onClick={(event) => {
              openerRef.current = event.currentTarget
              setActive(index)
            }}
          >
            <img
              src={image.image}
              alt={image.alt_text || `تصویر ناوگان و تجهیزات ${index + 1}`}
              loading="lazy"
              decoding="async"
              width="640"
              height="480"
            />
            {image.alt_text && <span>{image.alt_text}</span>}
          </button>
        ))}
      </div>
      {active !== null && (
        <div
          className="tx-lightbox-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setActive(null)
          }}
        >
          <div className="tx-lightbox" role="dialog" aria-modal="true" aria-label="نمایش تصاویر ناوگان و تجهیزات">
            <div className="tx-lightbox-toolbar">
              <span>{active + 1} از {images.length}</span>
              <button ref={closeRef} type="button" aria-label="بستن تصویر" onClick={() => setActive(null)}>
                <Icon name="x" />
              </button>
            </div>
            <img
              src={images[active].image}
              alt={images[active].alt_text || `تصویر ناوگان و تجهیزات ${active + 1}`}
              decoding="async"
            />
            <div className="tx-lightbox-footer">
              {images[active].alt_text && <p>{images[active].alt_text}</p>}
              {images.length > 1 && (
                <div className="tx-lightbox-nav">
                  <button type="button" aria-label="تصویر قبلی" onClick={() => setActive((active - 1 + images.length) % images.length)}>
                    <Icon name="chev-r" />
                  </button>
                  <button type="button" aria-label="تصویر بعدی" onClick={() => setActive((active + 1) % images.length)}>
                    <Icon name="chev-l" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
