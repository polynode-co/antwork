/**
 * @jest-environment jsdom
 */
/**
 * A copy button whose clipboard write is refused (`NotAllowedError`, or no
 * `navigator.clipboard` on an insecure origin) neither throws nor stays
 * silent: `copyToClipboard` tries a selected-textarea copy, and when that is
 * refused too the API key's reveal dialog says to copy the key by hand,
 * with the key still on screen.
 *
 * Every other `navigator.clipboard` call in `src/` sits in a `try` or carries
 * a `.catch`, so a refused write is never an unhandled rejection.
 */
import fs from 'fs'
import path from 'path'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ loading: false, user: null }) }))
jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => ({ currentWorkspace: null }) }))

import { copyToClipboard } from '@/lib/clipboard'
import { RevealKeyDialog } from '@/components/developer/api-keys-view'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const denied = () => Promise.reject(Object.assign(new Error('Write permission denied'), { name: 'NotAllowedError' }))
const writeText = jest.fn<Promise<void>, [string]>()
const execCommand = jest.fn<boolean, [string]>()

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined)
  execCommand.mockReset().mockReturnValue(false)
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
})

describe('copyToClipboard', () => {
  it('uses the Clipboard API when it is allowed', async () => {
    await expect(copyToClipboard('abc')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('abc')
    expect(execCommand).not.toHaveBeenCalled()
  })

  it('falls back to a selected-textarea copy when the write is denied', async () => {
    writeText.mockImplementation(denied)
    execCommand.mockImplementation(() => {
      expect((document.activeElement as HTMLTextAreaElement).value).toBe('abc')
      return true
    })
    await expect(copyToClipboard('abc')).resolves.toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('falls back when there is no Clipboard API at all', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    execCommand.mockReturnValue(true)
    await expect(copyToClipboard('abc')).resolves.toBe(true)
  })

  it('answers false, without throwing, when both are refused', async () => {
    writeText.mockImplementation(denied)
    execCommand.mockImplementation(() => {
      throw new Error('refused')
    })
    await expect(copyToClipboard('abc')).resolves.toBe(false)
    expect(document.querySelector('textarea')).toBeNull()
  })
})

describe('API key reveal dialog', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const t = ((key: string) => key) as unknown as Parameters<typeof RevealKeyDialog>[0]['t']
    await act(async () => {
      root.render(<RevealKeyDialog revealed={{ token: 'ak_secret_token', name: 'CI', scopes: ['posts:read'] }} onDone={() => {}} t={t} />)
    })
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const copyButton = () =>
    Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('reveal.copy'))!

  it('says "copied" when the copy works', async () => {
    await act(async () => copyButton().click())
    expect(document.body.textContent).toContain('reveal.copied')
    expect(document.body.textContent).not.toContain('reveal.copyFailed')
  })

  it('says to copy by hand, keeping the key on screen, when the browser refuses', async () => {
    writeText.mockImplementation(denied)
    await act(async () => copyButton().click())
    expect(document.body.textContent).toContain('reveal.copyFailed')
    expect(document.body.textContent).toContain('ak_secret_token')
    expect(document.body.textContent).not.toContain('reveal.copied')
  })
})

describe('every navigator.clipboard call in src/ handles a refusal', () => {
  const root = path.join(__dirname, '../../src')
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full)
    }
  }
  walk(root)

  const unguarded: string[] = []
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (!/navigator\.clipboard\s*(\?\.|\.)\s*writeText|navigator\.clipboard\s*$/.test(line)) return
      const before = lines.slice(Math.max(0, i - 4), i + 1).join('\n')
      const after = lines.slice(i, i + 10).join('\n')
      if (/\btry\s*\{/.test(before) || /\.catch\(/.test(after)) return
      unguarded.push(`${path.relative(root, file)}:${i + 1}`)
    })
  }

  it('finds the calls it checks', () => {
    expect(files.some((f) => f.endsWith(path.join('lib', 'clipboard.ts')))).toBe(true)
  })

  it('has none outside a try or without a .catch', () => {
    expect(unguarded).toEqual([])
  })
})
