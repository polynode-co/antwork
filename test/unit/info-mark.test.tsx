/**
 * @jest-environment jsdom
 */
/**
 * The info mark answers a tap, not only hover: a touch press toggles the
 * explanation, a tap outside closes it, a mouse opens it on hover and its
 * click keeps it open, and keyboard focus opens it. The marks that used a
 * `title` attribute or a hover tooltip now use it.
 */
import fs from 'fs'
import path from 'path'
import React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { InfoMark } from '@/components/ui/info-mark'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')
const TEXT = 'Why this number is the one to watch'

function pointer(target: Element, type: string, pointerType: string, init: MouseEventInit = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  target.dispatchEvent(event)
}

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<InfoMark text={TEXT} />))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.innerHTML = ''
})

const button = () => host.querySelector('button') as HTMLButtonElement
const shown = () => (document.body.textContent ?? '').includes(TEXT)

function tap(el: Element) {
  act(() => {
    pointer(el, 'pointerdown', 'touch')
    ;(el as HTMLElement).focus?.()
    pointer(el, 'pointerup', 'touch')
    pointer(el, 'click', 'touch')
  })
}

describe('InfoMark', () => {
  it('names the mark with its explanation for screen readers', () => {
    expect(button().getAttribute('aria-label')).toBe(TEXT)
    expect(shown()).toBe(false)
  })

  it('opens on a tap and closes on a second tap', () => {
    tap(button())
    expect(shown()).toBe(true)
    tap(button())
    expect(shown()).toBe(false)
  })

  it('closes on a tap outside', async () => {
    tap(button())
    expect(shown()).toBe(true)
    // Radix starts listening for outside presses a tick after opening, and on
    // touch it waits for the click that follows the press.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    const outside = document.createElement('div')
    document.body.appendChild(outside)
    act(() => {
      pointer(outside, 'pointerdown', 'touch')
      pointer(outside, 'click', 'touch')
    })
    expect(shown()).toBe(false)
  })

  it('opens on mouse hover, stays open on its click, and closes on leave', () => {
    act(() => pointer(button(), 'pointerover', 'mouse'))
    expect(shown()).toBe(true)
    act(() => {
      pointer(button(), 'pointerdown', 'mouse')
      pointer(button(), 'click', 'mouse')
    })
    expect(shown()).toBe(true)
    act(() => pointer(button(), 'pointerout', 'mouse', { relatedTarget: document.body }))
    expect(shown()).toBe(false)
  })

  it('opens on keyboard focus', () => {
    act(() => button().focus())
    expect(shown()).toBe(true)
  })
})

describe('hover-only info marks', () => {
  it('the analytics key metric and ranking line, and the compose publish mark, use InfoMark', () => {
    const analytics = read('src/components/workspace/analytics/platform-sections.tsx')
    expect(analytics).toContain('<InfoMark text={explain} />')
    expect(analytics).toContain('<InfoMark text={ranksTitle}')
    expect(analytics).not.toMatch(/title=\{(explain|ranksTitle)\}/)
    const compose = read('src/components/workspace/compose/compose-actions.tsx')
    expect(compose).toContain("<InfoMark text={t('tooltips.publishPost')} />")
  })
})
