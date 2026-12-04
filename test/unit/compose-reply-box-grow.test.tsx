/**
 * @jest-environment jsdom
 */
/**
 * An X thread's replies and a first comment sit in boxes that grow with their
 * text, like the caption box: a thread drafted elsewhere opens with every reply
 * readable, without scrolling inside a two-line box. Past a cap a box scrolls.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { SocialAccount } from '@/types/database'

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ access: { firstCommentPlatforms: ['linkedin'] } }),
}))
jest.mock('@/hooks/use-first-comment-locked', () => ({ useFirstCommentLocked: () => false }))

import { PostReplies, REPLY_BOX_MAX_HEIGHT } from '@/components/workspace/compose/post-replies'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// jsdom lays nothing out: a textarea's scrollHeight is its line count at 20px a
// line, plus its 16px of padding.
const LINE = 20
const linesOf = (el: HTMLTextAreaElement) => Math.max(el.value.split('\n').length, 2)
beforeAll(() => {
  Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLTextAreaElement) { return linesOf(this) * LINE + 16 },
  })
})
afterAll(() => {
  delete (HTMLTextAreaElement.prototype as { scrollHeight?: number }).scrollHeight
})

const account = (id: string, platform: string) => ({ id, platform, accountName: id }) as unknown as SocialAccount
const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')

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

function renderThread(parts: string[]) {
  act(() => {
    root.render(
      <PostReplies accounts={[account('x1', 'x')]} showAccountNames={false} threadParts={{ x1: parts }} workspaceId="w" />,
    )
  })
  return Array.from(container.querySelectorAll('textarea'))
}

describe('thread reply boxes', () => {
  it('open as tall as their text', () => {
    const boxes = renderThread([lines(6), lines(3)])
    expect(boxes.map(b => b.style.height)).toEqual([`${6 * LINE + 16}px`, `${3 * LINE + 16}px`])
    expect(boxes[0].style.overflowY).toBe('hidden')
  })

  it('grow and shrink as the reply is edited', () => {
    renderThread([lines(2)])
    expect(container.querySelector('textarea')!.style.height).toBe(`${2 * LINE + 16}px`)
    renderThread([lines(8)])
    expect(container.querySelector('textarea')!.style.height).toBe(`${8 * LINE + 16}px`)
    renderThread([lines(4)])
    expect(container.querySelector('textarea')!.style.height).toBe(`${4 * LINE + 16}px`)
  })

  it('stop at the cap and scroll past it', () => {
    const [box] = renderThread([lines(40)])
    expect(box.style.height).toBe(`${REPLY_BOX_MAX_HEIGHT}px`)
    expect(box.style.overflowY).toBe('auto')
  })

  it('refit when the window is resized', () => {
    const [box] = renderThread([lines(5)])
    box.style.height = '10px'
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(box.style.height).toBe(`${5 * LINE + 16}px`)
  })
})

describe('the first comment box', () => {
  it('opens as tall as its text', () => {
    act(() => {
      root.render(
        <PostReplies
          accounts={[account('li1', 'linkedin')]}
          showAccountNames={false}
          firstComments={{ li1: lines(7) }}
          workspaceId="w"
        />,
      )
    })
    expect(container.querySelector('textarea')!.style.height).toBe(`${7 * LINE + 16}px`)
  })
})
