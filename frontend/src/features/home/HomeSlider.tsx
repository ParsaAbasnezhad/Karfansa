import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, TouchEvent } from 'react'
import { formatNumber, formatShortDate } from '@/lib/format'
import type { HomeSlide } from '@/lib/types'
import { useSlides } from './data'
import { Icon } from './icons'
import './home-slider.css'

const AUTOPLAY_INTERVAL = 5000
const TRANSITION_DURATION = 720
const SWIPE_DISTANCE = 45
type Direction = 'next' | 'previous'

function SlideCopy({ slide }: { slide: HomeSlide }) {
  return (
    <div className="home-slider-content">
      <span className="home-slider-kicker">کارفنسا</span>
      <h1>{slide.title}</h1>
      {slide.short_text && <p className="home-slider-summary">{slide.short_text}</p>}
      {slide.description && (
        <p className="home-slider-description" title={slide.description}>
          {slide.description}
        </p>
      )}
      <time className="home-slider-date" dateTime={slide.created_at}>
        {formatShortDate(slide.created_at)}
      </time>
    </div>
  )
}

function SlideShow({ slides }: { slides: HomeSlide[] }) {
  const [index, setIndex] = useState(0)
  const [cycle, setCycle] = useState(0)
  const [outgoing, setOutgoing] = useState<{ slide: HomeSlide; direction: Direction } | null>(null)
  const [direction, setDirection] = useState<Direction>('next')
  const [manualChange, setManualChange] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [pageVisible, setPageVisible] = useState(() => !document.hidden)
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set())

  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const remaining = useRef(AUTOPLAY_INTERVAL)
  const slidesRef = useRef(slides)
  useEffect(() => {
    slidesRef.current = slides
  }, [slides])

  const count = slides.length
  const current = index % count
  const slide = slides[current]
  // حرکت اسلایدها با hover، فوکوس و لمس متوقف نمی‌شود؛ فقط تب غیرفعال تایمر را مکث می‌کند.
  const paused = !pageVisible

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const updatePreference = () => setReducedMotion(preference.matches)
    updatePreference()
    preference.addEventListener('change', updatePreference)
    const updateVisibility = () => setPageVisible(!document.hidden)
    document.addEventListener('visibilitychange', updateVisibility)
    return () => {
      preference.removeEventListener('change', updatePreference)
      document.removeEventListener('visibilitychange', updateVisibility)
    }
  }, [])

  const changeSlide = useCallback(
    (target: number, nextDirection: Direction, manual: boolean) => {
      const list = slidesRef.current
      const total = list.length
      const normalized = ((target % total) + total) % total
      remaining.current = AUTOPLAY_INTERVAL
      setCycle((value) => value + 1)
      setIndex((previous) => {
        const from = previous % total
        if (normalized !== from) {
          setOutgoing({ slide: list[from], direction: nextDirection })
          setDirection(nextDirection)
          setManualChange(manual)
        }
        return normalized
      })
    },
    [],
  )

  // تایمر خودکار: با هر تغییر اسلاید/cycle از نو شروع می‌شود و هنگام pause
  // زمان باقی‌مانده حفظ می‌شود.
  useEffect(() => {
    if (count < 2 || paused) return
    const started = performance.now()
    const timer = window.setTimeout(() => {
      changeSlide(current + 1, 'next', false)
    }, remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(
        0,
        remaining.current - (performance.now() - started),
      )
    }
  }, [count, current, cycle, paused, changeSlide])

  useEffect(() => {
    if (!outgoing) return
    const timer = window.setTimeout(() => setOutgoing(null), TRANSITION_DURATION)
    return () => window.clearTimeout(timer)
  }, [outgoing])

  // فقط عکس بعدی پیش‌بارگذاری می‌شود.
  useEffect(() => {
    if (count < 2) return
    const nextImage = slides[(current + 1) % count].image
    if (nextImage && !failedImages.has(nextImage)) {
      const image = new Image()
      image.src = nextImage
    }
  }, [count, current, failedImages, slides])

  function markImageFailed(src: string) {
    setFailedImages((previous) => new Set(previous).add(src))
  }

  function goTo(next: number, nextDirection: Direction) {
    changeSlide(next, nextDirection, true)
  }

  function handleTouchEnd(event: TouchEvent<HTMLElement>) {
    const start = touchStart.current
    touchStart.current = null
    if (!start || !event.changedTouches.length) return
    const deltaX = event.changedTouches[0].clientX - start.x
    const deltaY = event.changedTouches[0].clientY - start.y
    if (Math.abs(deltaX) < SWIPE_DISTANCE || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return
    goTo(current + (deltaX < 0 ? 1 : -1), deltaX < 0 ? 'next' : 'previous')
  }

  return (
    <section
      className={`home-slider${paused ? ' is-paused' : ''}`}
      style={
        {
          '--autoplay-duration': `${AUTOPLAY_INTERVAL}ms`,
          '--transition-duration': `${TRANSITION_DURATION}ms`,
        } as CSSProperties
      }
      dir="rtl"
      aria-label="اسلایدر صفحه اصلی"
      aria-roledescription="carousel"
      data-direction={direction}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault()
          goTo(
            current + (event.key === 'ArrowLeft' ? 1 : -1),
            event.key === 'ArrowLeft' ? 'next' : 'previous',
          )
        }
      }}
      onTouchStart={(event) => {
        if (event.touches.length !== 1) return
        touchStart.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
      }}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => {
        touchStart.current = null
      }}
    >
      {outgoing && !reducedMotion && (
        <div
          className={`home-slider-outgoing home-slider-outgoing-${outgoing.direction}`}
          aria-hidden="true"
        >
          {outgoing.slide.image && !failedImages.has(outgoing.slide.image) && (
            <img className="home-slider-image" src={outgoing.slide.image} alt="" decoding="async" />
          )}
          <div className="home-slider-shade" />
          <SlideCopy slide={outgoing.slide} />
        </div>
      )}
      <article
        key={slide.id}
        className="home-slider-slide"
        role="group"
        aria-roledescription="slide"
        aria-label={`${formatNumber(current + 1)} از ${formatNumber(count)}`}
        aria-live={manualChange ? 'polite' : 'off'}
      >
        {slide.image && !failedImages.has(slide.image) && (
          <img
            className="home-slider-image"
            src={slide.image}
            alt=""
            loading="eager"
            fetchPriority={current === 0 ? 'high' : undefined}
            decoding="async"
            onError={() => markImageFailed(slide.image!)}
          />
        )}
        <div className="home-slider-shade" />
        <SlideCopy slide={slide} />
      </article>

      {count > 1 && (
        <nav className="home-slider-controls" aria-label="کنترل اسلایدر">
          <div className="home-slider-arrows">
            <button
              type="button"
              aria-label="اسلاید قبلی"
              onClick={() => goTo(current - 1, 'previous')}
            >
              <Icon name="chev-r" />
            </button>
            <button
              type="button"
              aria-label="اسلاید بعدی"
              onClick={() => goTo(current + 1, 'next')}
            >
              <Icon name="chev-l" />
            </button>
          </div>
          <div className="home-slider-pagination" aria-label="انتخاب اسلاید">
            {slides.map((item, slideIndex) => (
              <button
                key={item.id}
                type="button"
                className={slideIndex === current ? 'is-active' : undefined}
                aria-label={`اسلاید ${formatNumber(slideIndex + 1)}`}
                aria-current={slideIndex === current ? 'true' : undefined}
                onClick={() => goTo(slideIndex, slideIndex < current ? 'previous' : 'next')}
              >
                {slideIndex === current && (
                  <span
                    key={`${item.id}-${cycle}`}
                    className="home-slider-progress"
                    aria-hidden="true"
                  />
                )}
              </button>
            ))}
          </div>
        </nav>
      )}
    </section>
  )
}

export function HomeSlider() {
  const slides = useSlides()
  if (slides.isPending)
    return (
      <div
        className="home-slider home-slider-loading"
        role="status"
        aria-label="در حال بارگذاری اسلایدها"
      />
    )
  if (slides.isError) {
    return (
      <div className="home-slider home-slider-message" role="alert">
        <p>اسلایدهای صفحه اصلی بارگذاری نشدند.</p>
        <button type="button" onClick={() => void slides.refetch()}>
          تلاش دوباره
        </button>
      </div>
    )
  }
  if (!slides.data.results.length) {
    return (
      <div className="home-slider home-slider-message" role="status">
        اسلاید فعالی برای نمایش وجود ندارد.
      </div>
    )
  }
  return <SlideShow slides={slides.data.results} />
}
