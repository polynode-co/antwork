/**
 * @jest-environment jsdom
 */
/**
 * on Connections with Chrome's page translation on, picking
 * another network in "Add a network" left the translated text of the earlier
 * one in the detail pane. The Connect button kept saying "Connect YouTube"
 * and started a TikTok connect.
 *
 * The translator takes React's text nodes out of the page and puts `<font>`
 * wrappers with its own text in their place. React then writes the next value
 * into a node that is no longer on the page. `translate()` below does what the
 * translator does to every text node in the panel; the guard React relies on
 * there (`translation-dom-guard.ts`) is installed as in the app.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})
jest.mock('@/i18n/routing', () => ({ Link: ({ children }: { children: React.ReactNode }) => children }))
jest.mock('next/image', () => ({ __esModule: true, default: () => null }))

import en from '@/messages/en.json'
import { AddNetworkPanel } from '@/components/connections/add-network-panel'
import { SwappedText } from '@/components/ui/swapped-text'
import { installBrowserTranslationDomGuard } from '@/lib/translation-dom-guard'
import type { SocialPlatform } from '@/components/socials/platform-brand'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Every text node under `root`, swapped for Chrome's `<font><font>` pair holding "[es] text". */
function translate(root: Element) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text
    // Already translated, or whitespace the translator leaves alone.
    if (text.parentElement?.nodeName === 'FONT' || !text.data.trim()) continue
    nodes.push(text)
  }
  for (const text of nodes) {
    const outer = document.createElement('font')
    outer.setAttribute('style', 'vertical-align: inherit;')
    const inner = document.createElement('font')
    inner.setAttribute('style', 'vertical-align: inherit;')
    inner.textContent = `[es] ${text.data}`
    outer.appendChild(inner)
    text.replaceWith(outer)
  }
}

let container: HTMLElement
let root: Root

beforeAll(() => installBrowserTranslationDomGuard())

beforeEach(() => {
  document.documentElement.className = 'translated-ltr'
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.documentElement.className = ''
})

function Harness({ connecting, onConnect }: { connecting?: SocialPlatform; onConnect: (p: SocialPlatform) => void }) {
  const [selected, setSelected] = React.useState<SocialPlatform>('youtube')
  return (
    <AddNetworkPanel
      accounts={[]}
      selected={selected}
      onSelect={setSelected}
      onConnect={onConnect}
      connecting={connecting === selected}
      limitReached={false}
      isComingSoon={() => false}
    />
  )
}

// The one button outside the network list (no close button: `onClose` is not passed).
const connectButton = () => Array.from(container.querySelectorAll('button')).find((b) => !b.closest('ul'))!
const listButton = (name: string) =>
  Array.from(container.querySelectorAll('ul button')).find((b) => b.textContent?.includes(name)) as HTMLButtonElement

describe('Add a network on a translated page', () => {
  it('names the network picked after translation on the Connect button, and connects that one', () => {
    const onConnect = jest.fn()
    act(() => root.render(<Harness onConnect={onConnect} />))
    expect(connectButton().textContent).toContain('YouTube')

    translate(container)
    act(() => listButton('TikTok').click())

    const label = connectButton().textContent ?? ''
    expect(label).toContain('TikTok')
    expect(label).not.toContain('YouTube')
    // The pane under the button moved on too: its head names TikTok.
    expect(container.querySelector('h3')?.textContent).toBe('TikTok')

    act(() => connectButton().click())
    expect(onConnect).toHaveBeenCalledWith('tiktok')
  })

  it('shows the in-flight label when the translated button starts connecting', () => {
    const render = (connecting?: SocialPlatform) =>
      act(() => root.render(<Harness connecting={connecting} onConnect={() => {}} />))
    render()
    translate(container)
    render('youtube')
    expect(connectButton().textContent).toContain(en.socials.addNetwork.connecting.replace('{name}', 'YouTube'))
  })
})

describe('SwappedText', () => {
  it('draws a new value on a translated page', () => {
    const Label = ({ text }: { text: string }) => (
      <p>
        <SwappedText>{text}</SwappedText>
      </p>
    )
    act(() => root.render(<Label text="2 selected" />))
    translate(container)
    act(() => root.render(<Label text="3 selected" />))
    expect(container.textContent).toBe('3 selected')
  })
})
