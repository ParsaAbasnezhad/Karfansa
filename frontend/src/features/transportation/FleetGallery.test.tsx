import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { FleetGallery } from './FleetGallery'
import type { TransportCompanyImage } from './types'

function galleryImages(count: number): TransportCompanyImage[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    image: `/api/v1/transport-companies/alpha/gallery/${index + 1}/file/`,
    alt_text: `کامیون ${index + 1}`,
    sort_order: index,
  }))
}

describe('public fleet gallery', () => {
  it.each([0, 1, 2, 3])('renders %i approved images without placeholders', (count) => {
    const { container } = render(<FleetGallery images={galleryImages(count)} />)
    const gallery = container.querySelector('.tx-gallery')
    if (count === 0) {
      expect(gallery).not.toBeInTheDocument()
      return
    }
    expect(gallery).toHaveAttribute('data-count', String(count))
    expect(within(gallery as HTMLElement).getAllByRole('img')).toHaveLength(count)
    expect(within(gallery as HTMLElement).getAllByRole('button')).toHaveLength(count)
    expect(within(gallery as HTMLElement).getAllByRole('img')[0]).toHaveAttribute('loading', 'lazy')
  })

  it('opens an accessible lightbox, navigates by keyboard and restores focus', async () => {
    const user = userEvent.setup()
    render(<FleetGallery images={galleryImages(3)} />)
    const opener = screen.getByRole('button', { name: /نمایش تصویر 1 از 3/ })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'نمایش تصاویر ناوگان و تجهیزات' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getByRole('img')).toHaveAttribute('alt', 'کامیون 1')
    expect(screen.getByRole('button', { name: 'بستن تصویر' })).toHaveFocus()

    await user.keyboard('{ArrowLeft}')
    expect(within(dialog).getByRole('img')).toHaveAttribute('alt', 'کامیون 2')
    await user.keyboard('{ArrowRight}')
    expect(within(dialog).getByRole('img')).toHaveAttribute('alt', 'کامیون 1')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })
})
