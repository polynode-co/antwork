/**
 * @jest-environment jsdom
 */
/**
 * The onboarding boxes that show a prompt to paste: a tap anywhere on the box
 * copies it with the button's own feedback and event, and a drag that selects
 * part of the text is left alone.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}))
jest.mock('next/navigation', () => ({ useParams: () => ({}), useRouter: () => ({ push: jest.fn() }) }))
jest.mock('@/lib/analytics', () => ({
  activation: { aiFirstPromptCopied: jest.fn(), aiConnectAttempted: jest.fn() },
}))
jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: jest.fn() }))
jest.mock('@/components/forms/shared/platform-selector', () => ({ useSocialAccounts: jest.fn() }))
jest.mock('@/components/onboarding/install-panel', () => ({ useConnectedClientsPolling: jest.fn() }))
jest.mock('@/components/brand/anty', () => ({ Anty: () => null }))

import { PromptBox } from '@/components/onboarding/prompt-box'
import { FirstPromptCard } from '@/components/onboarding/first-prompt-card'
import { SetupPromptCard } from '@/components/onboarding/setup-prompt-card'
import { FirstRunEmptyState } from '@/components/onboarding/first-run-guide'
import { activation } from '@/lib/analytics'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
const writeText = jest.fn<Promise<void>, [string]>()
const onCopy = jest.fn()

beforeEach(() => {
  jest.clearAllMocks()
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.getSelection()?.removeAllRanges()
})

const box = () => container.querySelector<HTMLElement>('[data-copy-prompt]')!
const button = (label: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === label)

async function click(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

describe('onboarding prompt boxes', () => {
  const cases = [
    {
      name: 'first post step',
      element: <PromptBox prompt="Draft a post" copyLabel="copy" copiedLabel="copied" onCopy={onCopy} />,
      event: onCopy,
    },
    {
      name: 'first prompt card',
      element: <FirstPromptCard clientId="claude" clientName="Claude" />,
      event: activation.aiFirstPromptCopied,
    },
    { name: 'setup prompt preview', element: <SetupPromptCard />, event: activation.aiConnectAttempted },
    { name: 'first-run guide', element: <FirstRunEmptyState surface="posts" step="prompt" />, event: null },
  ]

  it.each(cases)('$name: a tap on the box copies like the button', async ({ element, event }) => {
    await act(async () => root.render(element))
    if (!box()) await click(button('preview')!)
    await click(box())
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(box().textContent).toContain(writeText.mock.calls[0][0])
    expect(button('copied')).toBeDefined()
    if (event) expect(event).toHaveBeenCalledTimes(1)

    await click(button('copied')!)
    expect(writeText.mock.calls[1]).toEqual(writeText.mock.calls[0])
    if (event) {
      const { calls } = (event as jest.Mock).mock
      expect(calls[1]).toEqual(calls[0])
    }
  })

  it.each(cases)('$name: a selection made in the box is left alone', async ({ element, event }) => {
    await act(async () => root.render(element))
    if (!box()) await click(button('preview')!)
    // `select-all` would turn every plain click into a selection.
    expect(box().className).not.toContain('select-all')
    const range = document.createRange()
    range.selectNodeContents(box())
    window.getSelection()!.addRange(range)
    await click(box())
    expect(writeText).not.toHaveBeenCalled()
    if (event) expect(event).not.toHaveBeenCalled()
  })
})
