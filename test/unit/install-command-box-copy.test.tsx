/**
 * @jest-environment jsdom
 */
/**
 * The command box in a client's install steps (Claude Code, Codex): a tap
 * anywhere on the box copies the command, shows the same tick as the corner
 * icon and records the same attempt. A drag that selects part of the command
 * is left alone, so the text can still be selected by hand.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/lib/analytics', () => ({ activation: { aiWalkthroughPlayed: jest.fn() } }))

import { InstallInstructions } from '@/components/onboarding/install-instructions'
import { MCP_CLIENTS } from '@/lib/mcp-install'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const client = MCP_CLIENTS.find((c) => c.install.kind === 'command')!
const command = (client.install as { command: string }).command

let container: HTMLDivElement
let root: Root
const writeText = jest.fn<Promise<void>, [string]>()
const onAttempt = jest.fn()

beforeEach(async () => {
  writeText.mockReset().mockResolvedValue(undefined)
  onAttempt.mockReset()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root.render(<InstallInstructions client={{ ...client, walkthrough: undefined }} onAttempt={onAttempt} />)
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  window.getSelection()?.removeAllRanges()
})

const box = () => container.querySelector<HTMLElement>('pre[data-copy-command]')!
const icon = () => box().parentElement!.querySelector<HTMLButtonElement>('button')!

async function click(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

describe('install command box', () => {
  it('copies the command, shows the tick and records the attempt on a tap on the box', async () => {
    expect(icon().getAttribute('aria-label')).toBe('copy')
    await click(box())
    expect(writeText).toHaveBeenCalledWith(command)
    expect(onAttempt).toHaveBeenCalledWith('command')
    expect(icon().getAttribute('aria-label')).toBe('copied')
  })

  it('copies once and records one attempt from the corner icon', async () => {
    await click(icon())
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(onAttempt).toHaveBeenCalledTimes(1)
    expect(icon().getAttribute('aria-label')).toBe('copied')
  })

  it('leaves a text selection made inside the box alone', async () => {
    const text = box().querySelector('code')!.lastChild!
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, 6)
    window.getSelection()!.addRange(range)
    await click(box())
    expect(writeText).not.toHaveBeenCalled()
    expect(onAttempt).not.toHaveBeenCalled()
  })
})
