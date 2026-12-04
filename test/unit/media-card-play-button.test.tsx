/**
 * @jest-environment jsdom
 */
/**
 * In the composer's media picker, pressing a card selects it. A video card
 * draws a play mark over its thumbnail, so there the mark is a button of its
 * own that plays the video and leaves the selection alone. Without `onPlay`
 * (the media page, where the card itself opens the file) it stays decoration.
 */
import React, { act } from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { createRoot, type Root } from 'react-dom/client'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { MediaCard } from '@/components/media/media-card'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

class NoopObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = NoopObserver

const video = {
  id: 'm1',
  name: 'clip.mp4',
  url: 'https://example.com/clip.mp4',
  type: 'video' as const,
  size: 4_000_000,
  usedInPosts: 0,
  uploadedAt: new Date(),
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render(props: Partial<React.ComponentProps<typeof MediaCard>>) {
  const onOpen = jest.fn()
  const onToggleSelect = jest.fn()
  act(() => {
    root.render(
      <MediaCard
        file={video}
        selected={false}
        usageLabel="Unused"
        onOpen={onOpen}
        onToggleSelect={onToggleSelect}
        {...props}
      />
    )
  })
  return { onOpen, onToggleSelect }
}

describe('MediaCard play mark', () => {
  it('with onPlay, pressing the mark plays and does not open or select the card', () => {
    const onPlay = jest.fn()
    const { onOpen, onToggleSelect } = render({ onPlay, playLabel: 'Play clip.mp4' })
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Play clip.mp4"]')
    expect(button).not.toBeNull()

    act(() => button!.click())
    expect(onPlay).toHaveBeenCalledTimes(1)
    expect(onOpen).not.toHaveBeenCalled()
    expect(onToggleSelect).not.toHaveBeenCalled()
  })

  it('Enter on the mark does not reach the card', () => {
    const onPlay = jest.fn()
    const { onOpen } = render({ onPlay, playLabel: 'Play clip.mp4' })
    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Play clip.mp4"]')!
    act(() => {
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('pressing the rest of the card still opens it', () => {
    const { onOpen } = render({ onPlay: jest.fn(), playLabel: 'Play clip.mp4' })
    act(() => container.querySelector<HTMLElement>('[role="button"]')!.click())
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('without onPlay the mark is decoration, not a button', () => {
    render({})
    expect(container.querySelectorAll('button')).toHaveLength(0)
  })

  it('an image card has no play button', () => {
    render({ file: { ...video, name: 'a.png', url: 'https://example.com/a.png', type: 'image' }, onPlay: jest.fn(), playLabel: 'Play' })
    expect(container.querySelectorAll('button')).toHaveLength(0)
  })
})

describe('the picker plays a library video', () => {
  const MODAL = readFileSync(join(process.cwd(), 'src/components/posts/dialogs/upload-media-modal.tsx'), 'utf8')

  it('wires the play mark to a player inside the dialog', () => {
    expect(MODAL).toContain('onPlay={() => setPlaying(file)}')
    expect(MODAL).toContain('<video')
    expect(MODAL).toContain('controls')
    // A viewer portalled outside the Radix dialog would read as a click
    // outside and close the picker.
    expect(MODAL).not.toContain('MediaPreviewDialog')
  })

  it('names the play and close controls in both locales', () => {
    for (const messages of [en, es]) {
      expect(messages.mediaSelection.playVideo).toContain('{name}')
      expect(messages.mediaSelection.closeVideo).toBeTruthy()
    }
  })
})
