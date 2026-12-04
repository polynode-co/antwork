/**
 * @jest-environment jsdom
 */
/**
 * The composer's white caption box reads as one text field: a press on its
 * empty space focuses the caption with the caret at the end, while the chips,
 * their links and buttons keep their own behaviour.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { UserTag } from '@/types/database'

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/components/workspace/compose/mention-autocomplete', () => ({ MentionAutocomplete: () => null }))

import { PostContentEditor } from '@/components/workspace/compose/post-content-editor'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const tag: UserTag = { username: 'Acme', platformId: 'urn:li:organization:1', platform: 'linkedin', type: 'mention', handle: 'acme' }

let container: HTMLDivElement
let root: Root

function render(props: Partial<React.ComponentProps<typeof PostContentEditor>> = {}) {
  act(() => {
    root.render(
      <PostContentEditor
        content="Hello @Acme"
        onChange={() => {}}
        socialAccounts={[]}
        userTags={[tag]}
        onUserTagsChange={() => {}}
        {...props}
      />,
    )
  })
}

function press(el: Element) {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
  act(() => { el.dispatchEvent(event) })
  return event
}

const textarea = () => container.querySelector('textarea')!
const box = () => container.querySelector('div[style*="min-height"]')!

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('caption box click', () => {
  it('a press on the padding focuses the caption with the caret at the end', () => {
    render()
    const padding = box().firstElementChild!
    const event = press(padding)
    expect(document.activeElement).toBe(textarea())
    expect(textarea().selectionStart).toBe('Hello @Acme'.length)
    expect(textarea().selectionEnd).toBe('Hello @Acme'.length)
    expect(event.defaultPrevented).toBe(true)
  })

  it('a press on the outer box focuses the caption too', () => {
    render()
    press(box())
    expect(document.activeElement).toBe(textarea())
  })

  it('a press on a chip, its link or its remove button is left alone', () => {
    render()
    const chip = container.querySelector('[data-caption-chip]')!
    for (const el of [chip, chip.querySelector('a')!, chip.querySelector('button')!]) {
      const event = press(el)
      expect(event.defaultPrevented).toBe(false)
      expect(document.activeElement).not.toBe(textarea())
    }
  })

  it('a press on the textarea itself keeps the browser caret placement', () => {
    render()
    const event = press(textarea())
    expect(event.defaultPrevented).toBe(false)
  })

  it('a read-only caption is not focused', () => {
    render({ isReadOnly: true })
    const event = press(box().firstElementChild!)
    expect(event.defaultPrevented).toBe(false)
    expect(document.activeElement).not.toBe(textarea())
  })
})
