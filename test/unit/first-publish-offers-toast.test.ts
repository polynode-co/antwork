/**
 * The composer's offers once the first post is live (#2640, #3626): the
 * second network first, then Autopilot, and with the flag off (the route
 * answers no second-network offer) the Autopilot toast alone, as before.
 */
const toastFn = jest.fn()
jest.mock('sonner', () => ({ toast: (...args: unknown[]) => toastFn(...args) }))
const captured: Array<[string, Record<string, unknown>]> = []
jest.mock('@/lib/posthog-ready', () => ({
  whenPostHogReady: (fn: (p: { capture: (e: string, props: Record<string, unknown>) => void }) => void) =>
    fn({ capture: (event, props) => captured.push([event, props]) }),
}))

import { offerAutopilotAfterFirstPublish } from '@/components/routines/autopilot-offer-toast'

const store = new Map<string, string>()
beforeAll(() => {
  ;(globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  }
})
afterAll(() => {
  delete (globalThis as { window?: unknown }).window
})

const DRAFT = {
  kind: 'draft',
  publishedPlatform: 'linkedin',
  variant: 'test',
  accountId: 'x1',
  platform: 'x',
  accountName: 'Acme on X',
  sourcePostId: 'p1',
}

function answer(body: unknown) {
  globalThis.fetch = jest.fn(async () => ({ ok: true, json: async () => body })) as unknown as typeof fetch
}

async function offer(navigate = jest.fn()) {
  await offerAutopilotAfterFirstPublish({
    workspaceId: 'ws1',
    postIds: ['p1'],
    getToken: async () => 'token',
    t: (key) => `autopilot.${key}`,
    tSecond: (key, values) => `second.${key}${values?.account ? `:${values.account}` : ''}`,
    navigate,
    platformName: (p) => p.toUpperCase(),
  })
  await jest.runAllTimersAsync()
  return navigate
}

beforeEach(() => {
  jest.useFakeTimers()
  toastFn.mockReset()
  captured.length = 0
  store.clear()
})
afterEach(() => jest.useRealTimers())

it('asks the first-publish-offers route for the posts that went live', async () => {
  answer({ autopilot: false, secondNetwork: null })
  await offer()
  expect(globalThis.fetch).toHaveBeenCalledWith(
    '/api/workspace/ws1/first-publish-offers?postIds=p1',
    { headers: { Authorization: 'Bearer token' } }
  )
  expect(toastFn).not.toHaveBeenCalled()
})

it('offers the second network first, then Autopilot', async () => {
  answer({ autopilot: true, secondNetwork: DRAFT })
  const navigate = await offer()
  expect(toastFn.mock.calls.map((c) => c[0])).toEqual(['second.draftTitle:Acme on X', 'autopilot.title'])
  expect(captured.map(([e]) => e)).toEqual(['second_network_offer_shown', 'autopilot_offer_shown'])
  expect(captured[0][1]).toMatchObject({
    surface: 'web',
    offer: 'draft',
    platform: 'x',
    variant: 'test',
    '$feature/second-network-offer': 'test',
  })

  toastFn.mock.calls[0][1].action.onClick()
  expect(navigate).toHaveBeenCalledWith('/workspace/ws1/compose?postId=p1&reuse=x1')
  expect(captured.at(-1)?.[0]).toBe('second_network_offer_accepted')
})

it('keeps the Autopilot toast alone in the control group', async () => {
  answer({ autopilot: true, secondNetwork: null })
  await offer()
  expect(toastFn.mock.calls.map((c) => c[0])).toEqual(['autopilot.title'])
})

it('offers a connect on a one-network workspace, to the account picker', async () => {
  answer({ autopilot: false, secondNetwork: { kind: 'connect', publishedPlatform: 'linkedin', variant: 'test' } })
  const navigate = await offer()
  expect(toastFn.mock.calls.map((c) => c[0])).toEqual(['second.connectTitle'])
  toastFn.mock.calls[0][1].action.onClick()
  expect(navigate).toHaveBeenCalledWith('/workspace/ws1/connections?addAccount=1')
})

it('does not offer the second network again once dismissed', async () => {
  answer({ autopilot: true, secondNetwork: DRAFT })
  await offer()
  toastFn.mock.calls[0][1].onDismiss()
  toastFn.mockReset()
  await offer()
  expect(toastFn.mock.calls.map((c) => c[0])).toEqual(['autopilot.title'])
})
