import { act, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { HomeSlider } from './HomeSlider'

const slides = [
  {
    id: 1,
    title: 'اسلاید اول',
    short_text: 'متن اول',
    description: 'شرح اول',
    image: '/media/slides/first.jpg',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 2,
    title: 'اسلاید دوم',
    short_text: 'متن دوم',
    description: 'شرح دوم',
    image: '/media/slides/second.jpg',
    created_at: '2026-01-02T00:00:00Z',
  },
]

describe('HomeSlider', () => {
  it('loads admin-managed slides and switches with accessible controls', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ results: slides }) })
    vi.stubGlobal('fetch', fetchMock)

    const { container } = renderWithProviders(<HomeSlider />)

    expect(await screen.findByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
    expect(container.querySelector('.home-slider-image')).toHaveAttribute(
      'src',
      '/media/slides/first.jpg',
    )
    expect(container.querySelector('.home-slider-image')).toHaveAttribute('fetchpriority', 'high')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/home/slides/')
    expect(container.querySelector('.home-slider-description')).toHaveTextContent(
      slides[0].description,
    )
    expect(container.querySelector('.home-slider-actions')).not.toBeInTheDocument()
    expect(container.querySelector('.home-slider-playback')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'اسلاید بعدی' }))
    expect(screen.getByRole('heading', { name: 'اسلاید دوم' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'اسلاید ۱' }))
    expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
  })

  it('shows a clear empty state when no slide is active', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [] }) }),
    )
    renderWithProviders(<HomeSlider />)
    expect(await screen.findByText('اسلاید فعالی برای نمایش وجود ندارد.')).toBeInTheDocument()
  })

  it('autoplays every five seconds even when the pointer rests on the slide', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: slides }) }),
    )
    vi.useFakeTimers()
    try {
      const { container } = renderWithProviders(<HomeSlider />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
      const slider = container.querySelector('.home-slider')!

      act(() => vi.advanceTimersByTime(2000))
      fireEvent.pointerEnter(slider, { pointerType: 'mouse' })
      act(() => vi.advanceTimersByTime(2900))
      expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
      expect(slider).not.toHaveClass('is-paused')
      act(() => vi.advanceTimersByTime(200))
      expect(screen.getByRole('heading', { name: 'اسلاید دوم' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('supports RTL keyboard navigation without pausing autoplay', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: slides }) }),
    )
    const { container } = renderWithProviders(<HomeSlider />)
    expect(await screen.findByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
    const slider = container.querySelector('.home-slider')!

    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(screen.getByRole('heading', { name: 'اسلاید دوم' })).toBeInTheDocument()
    expect(slider).not.toHaveClass('is-paused')
    expect(slider.querySelector('.home-slider-playback')).not.toBeInTheDocument()

    fireEvent.touchStart(slider, { touches: [{ clientX: 100, clientY: 50 }] })
    fireEvent.touchEnd(slider, { changedTouches: [{ clientX: 170, clientY: 52 }] })
    expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
  })

  it('keeps autoplay available after a mobile swipe', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: slides }) }),
    )
    vi.useFakeTimers()
    try {
      const { container } = renderWithProviders(<HomeSlider />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      const slider = container.querySelector('.home-slider')!
      fireEvent.pointerEnter(slider, { pointerType: 'touch' })
      fireEvent.touchStart(slider, { touches: [{ clientX: 100, clientY: 50 }] })
      fireEvent.touchEnd(slider, { changedTouches: [{ clientX: 40, clientY: 50 }] })
      expect(screen.getByRole('heading', { name: 'اسلاید دوم' })).toBeInTheDocument()
      expect(slider).not.toHaveClass('is-paused')
      act(() => vi.advanceTimersByTime(5000))
      expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('pauses autoplay in an inactive tab and resumes when the tab becomes visible', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: slides }) }),
    )
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden')
    let hidden = true
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    vi.useFakeTimers()
    try {
      renderWithProviders(<HomeSlider />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      act(() => vi.advanceTimersByTime(10000))
      expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
      hidden = false
      fireEvent(document, new Event('visibilitychange'))
      act(() => vi.advanceTimersByTime(5000))
      expect(screen.getByRole('heading', { name: 'اسلاید دوم' })).toBeInTheDocument()
    } finally {
      if (originalHidden) Object.defineProperty(document, 'hidden', originalHidden)
      else Reflect.deleteProperty(document, 'hidden')
      vi.useRealTimers()
    }
  })

  it('continues autoplay when reduced motion is requested', async () => {
    vi.stubEnv('VITE_USE_MOCK', 'false')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: slides }) }),
    )
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    vi.useFakeTimers()
    try {
      renderWithProviders(<HomeSlider />)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      act(() => vi.advanceTimersByTime(15000))
      expect(screen.getByRole('heading', { name: 'اسلاید دوم' })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'اسلاید بعدی' }))
      expect(screen.getByRole('heading', { name: 'اسلاید اول' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})
