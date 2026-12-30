/**
 * @jest-environment jsdom
 */
/**
 * Web onboarding, the posting-times page: Continue saves the workspace first.
 * A save that stays pending shows it is working, then offers a retry, and the
 * page moves on once the save lands without waiting for the data refresh.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const mockUpdateWorkspace = jest.fn()
const mockRefreshData = jest.fn()

jest.mock('next-intl', () => {
  const t = (key: string) => key
  return { useTranslations: () => t, useLocale: () => 'en' }
})
jest.mock('@/components/auth/auth-context', () => {
  const auth = {
    user: { uid: 'u1', getIdToken: async () => 'token' },
    userProfile: { onboardingFlow: { step: 'cadence', answers: {}, skipped: [], at: 1 } },
    refreshUserProfile: jest.fn(),
    access: undefined,
  }
  return { useAuth: () => auth }
})
jest.mock('@/contexts/workspace-context', () => {
  const workspace = { id: 'ws1', name: 'Acme' }
  return {
    useWorkspace: () => ({
      currentWorkspace: workspace,
      scheduledPosts: [],
      refreshPosts: jest.fn(),
      refreshData: mockRefreshData,
    }),
  }
})
jest.mock('@/components/forms/shared/platform-selector', () => ({ useSocialAccounts: () => ({ socialAccounts: [] }) }))
jest.mock('@/components/onboarding/install-panel', () => ({ useConnectedClientsPolling: () => [] }))
jest.mock('@/components/onboarding/install-instructions', () => ({ InstallInstructions: () => null }))
jest.mock('@/components/onboarding/setup-prompt-card', () => ({ SetupPromptCard: () => null }))
jest.mock('@/components/socials/instagram-account-check', () => ({
  InstagramAccountCheck: () => null,
  instagramCheckNeeded: () => false,
}))
jest.mock('@/services/database-service', () => ({
  DatabaseService: { updateWorkspace: (...args: unknown[]) => mockUpdateWorkspace(...args) },
}))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/socials/connect-ticket-client', () => ({ fetchConnectTicket: jest.fn() }))

import { WebOnboardingFlow } from '@/components/onboarding/web-onboarding-flow'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Pending = { resolve: () => void; reject: (error: Error) => void }

describe('the posting-times page while its save is pending', () => {
  let host: HTMLDivElement
  let root: Root
  let saves: Pending[]

  const button = (label: string) =>
    Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label) as HTMLButtonElement | undefined
  const heading = () => host.querySelector('h1')?.textContent
  const click = (el?: HTMLElement | null) =>
    act(async () => {
      if (!el) throw new Error('nothing to click')
      el.click()
    })
  const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms))

  beforeEach(async () => {
    jest.useFakeTimers()
    window.localStorage.clear()
    saves = []
    mockUpdateWorkspace.mockReset().mockImplementation(
      () => new Promise<void>((resolve, reject) => saves.push({ resolve, reject }))
    )
    // A refresh that never answers: nothing may wait for it.
    mockRefreshData.mockReset().mockReturnValue(new Promise(() => {}))
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as never
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => root.render(<WebOnboardingFlow />))
    expect(heading()).toBe('cadence.title')
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    jest.useRealTimers()
  })

  it('says it is saving, and saves once', async () => {
    await click(button('continue'))
    const saving = button('saving')
    expect(saving?.disabled).toBe(true)
    expect(saving?.getAttribute('aria-busy')).toBe('true')
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
    expect(mockUpdateWorkspace).toHaveBeenCalledTimes(1)
  })

  it('moves on when the save lands, without waiting for the refresh', async () => {
    await click(button('continue'))
    await act(async () => saves[0].resolve())
    expect(mockRefreshData).toHaveBeenCalledTimes(1)
    expect(heading()).toBe('connectAi.title')
    expect(button('saving')).toBeUndefined()
  })

  it('offers a retry when the save takes too long, and the retry moves on', async () => {
    await click(button('continue'))
    await wait(7_999)
    expect(button('retry')).toBeUndefined()
    await wait(1)
    expect(host.querySelector('[role="status"]')?.textContent).toBe('slow')
    await click(button('retry'))
    expect(mockUpdateWorkspace).toHaveBeenCalledTimes(2)
    expect(button('saving')).toBeDefined()

    // The first try failing late says nothing about the second.
    await act(async () => saves[0].reject(new Error('late')))
    expect(host.querySelector('[role="alert"]')).toBeNull()
    await act(async () => saves[1].resolve())
    expect(heading()).toBe('connectAi.title')
  })

  it('stays put when an old save lands after the answers changed', async () => {
    await click(button('continue'))
    await wait(8_000)
    await click(host.querySelector<HTMLElement>('[role="checkbox"]'))
    expect(button('continue')?.disabled).toBe(false)
    await act(async () => saves[0].resolve())
    expect(heading()).toBe('cadence.title')
  })

  it('stays on the page the person went back to', async () => {
    await click(button('continue'))
    await click(button('previous'))
    const went = heading()
    expect(went).not.toBe('cadence.title')
    await act(async () => saves[0].resolve())
    expect(heading()).toBe(went)
  })

  it('shows a failed save and lets them continue again', async () => {
    await click(button('continue'))
    await act(async () => saves[0].reject(new Error('refused')))
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('failed')
    expect(button('continue')?.disabled).toBe(false)
  })
})
