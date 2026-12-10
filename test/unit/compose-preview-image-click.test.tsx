/**
 * @jest-environment jsdom
 */
/**
 * An image in the composer's preview card opens the media viewer on that
 * image, as the thumbnails under the editor do. A video keeps its own play
 * button, and a card rendered without a handler stays a plain picture.
 */
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useTranslations: (ns: string) => (key: string) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key)
    },
  }
})
jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => ({ currentWorkspace: null }) }))
jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />, // eslint-disable-line @next/next/no-img-element
}))

import React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import fs from 'fs'
import path from 'path'
import { ComposePreviewCard } from '@/components/workspace/compose/compose-preview-card'
import type { ScheduledPost, SocialAccount } from '@/types/database'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const IMAGES = ['https://example.com/a.jpg', 'https://example.com/b.jpg', 'https://example.com/c.jpg']

let root: Root | null = null
let container: HTMLDivElement

function render(platform: string, mediaUrls: string[], onMediaClick?: (urls: string[], index: number) => void) {
  container = document.createElement('div')
  document.body.appendChild(container)
  const account = { id: 'acc', platform, accountName: 'Example', accountHandle: 'example' } as SocialAccount
  const post = { content: { text: 'Hello', mediaUrls } } as unknown as ScheduledPost
  act(() => {
    root = createRoot(container)
    root.render(<ComposePreviewCard post={post} account={account} onMediaClick={onMediaClick} />)
  })
}

const imageButtons = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="View image"]')]

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container.remove()
})

describe('preview card image click', () => {
  it('opens the viewer on the clicked image, with the card media', () => {
    const onMediaClick = jest.fn()
    render('linkedin', IMAGES, onMediaClick)
    const buttons = imageButtons()
    expect(buttons).toHaveLength(3)
    act(() => buttons[1].click())
    expect(onMediaClick).toHaveBeenCalledWith(IMAGES, 1)
  })

  it('opens a single full-width image at index 0', () => {
    const onMediaClick = jest.fn()
    render('instagram', IMAGES.slice(0, 1), onMediaClick)
    act(() => imageButtons()[0].click())
    expect(onMediaClick).toHaveBeenCalledWith(IMAGES.slice(0, 1), 0)
  })

  it('leaves a video to its play button', () => {
    const onMediaClick = jest.fn()
    render('linkedin', ['https://example.com/clip.mp4'], onMediaClick)
    expect(imageButtons()).toHaveLength(0)
    expect(container.querySelector('button[aria-label="Play video"]')).not.toBeNull()
  })

  it('stays a plain picture without a handler', () => {
    render('linkedin', IMAGES.slice(0, 1))
    expect(imageButtons()).toHaveLength(0)
    expect(container.querySelector('img')).not.toBeNull()
  })
})

describe('composer wiring', () => {
  const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')

  it('hands the same viewer to the thumbnails, the sidebar preview and the phone preview sheet', () => {
    const canvas = read('src/components/workspace/compose-canvas.tsx')
    expect(canvas).toContain('onMediaClick={openMediaViewer}')
    expect(canvas.match(/onPreviewMediaClick=\{openMediaViewer\}/g)).toHaveLength(2)
    expect(read('src/components/workspace/compose/compose-sidebar.tsx')).toContain('onMediaClick={onPreviewMediaClick}')
    expect(read('src/components/workspace/compose/mobile-compose.tsx')).toContain('onMediaClick={onMediaClick}')
  })
})
