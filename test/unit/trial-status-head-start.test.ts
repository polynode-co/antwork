/**
 * The trial status is read as soon as the user is known (#358), so the
 * countdown and the review card are in a workspace page's first frame. The
 * banner's first load takes that answer instead of asking again; a failed or
 * stale early read falls back to a read of its own, and a fresh tab cache
 * means no early read at all.
 */
const store = new Map<string, string>()
;(globalThis as { window?: unknown }).window = {
  sessionStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
}

import {
  firstTrialStatus,
  headStartTrialStatus,
  prefetchTrialStatus,
  trialCacheKey,
  whenTrialStatusReady,
} from '@/lib/billing/trial-status-client'

const fetchMock = jest.fn()
let n = 0
const newUser = () => ({ uid: `u${++n}`, getIdToken: async () => 't' }) as never as import('firebase/auth').User
const answer = { trial: { endsAt: '2026-12-23T09:00:00Z', showBanner: true }, ended: null }

beforeEach(() => {
  store.clear()
  fetchMock.mockReset().mockImplementation(async () => ({ ok: true, json: async () => answer }))
  global.fetch = fetchMock as unknown as typeof fetch
})

it('reads once: the first load takes the early answer, which the first render can use once it is in', async () => {
  const user = newUser()
  prefetchTrialStatus(user)
  prefetchTrialStatus(user)
  expect(headStartTrialStatus(user.uid)).toBeNull()
  await whenTrialStatusReady(user.uid)
  expect(headStartTrialStatus(user.uid)).toEqual(answer)
  await expect(firstTrialStatus(user)).resolves.toEqual(answer)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('reads again when the early read failed', async () => {
  const user = newUser()
  fetchMock.mockImplementationOnce(async () => ({ ok: false, json: async () => ({}) }))
  prefetchTrialStatus(user)
  await whenTrialStatusReady(user.uid)
  expect(headStartTrialStatus(user.uid)).toBeNull()
  await expect(firstTrialStatus(user)).resolves.toEqual(answer)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('starts nothing when this tab has a fresh answer, and the layout does not wait', async () => {
  const user = newUser()
  store.set(trialCacheKey(user.uid), JSON.stringify({ at: Date.now(), ...answer }))
  prefetchTrialStatus(user)
  expect(fetchMock).not.toHaveBeenCalled()
  await expect(whenTrialStatusReady(user.uid)).resolves.toBeUndefined()
})
