import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

describe('lazy markdown renderer', () => {
  it('shows the answer as plain text until the renderer chunk arrives, then renders markdown', async () => {
    vi.resetModules()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    vi.doMock('./MarkdownRenderer', async () => {
      await gate
      return vi.importActual('./MarkdownRenderer')
    })
    const { default: Markdown } = await import('./Markdown')

    render(<Markdown>{'**Keep the receipt**\n\nThen file.'}</Markdown>)
    const pending = screen.getByText(/Keep the receipt/)
    expect(pending).toHaveClass('markdown-pending')
    expect(pending.textContent).toContain('Then file.')

    release()
    expect((await screen.findByText('Keep the receipt')).tagName).toBe('STRONG')
    expect(document.querySelector('.markdown-pending')).toBeNull()
    vi.doUnmock('./MarkdownRenderer')
  })
})
