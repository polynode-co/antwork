/**
 * The browser's account reads are shared: one request per key in flight, its
 * answer reused for a few seconds, and a `fresh` read (after a connect or a
 * disconnect) reaching every subscriber. A page load used to send each request
 * four to six times, two Firestore queries apiece.
 */
import {
  fetchOwnedAccounts,
  fetchWorkspaceAccounts,
  onAccountsChanged,
  peekWorkspaceAccounts,
  prefetchWorkspaceAccounts,
} from '@/lib/socials/workspace-accounts-client'

const fetchMock = jest.fn()
const user = { uid: 'u1', getIdToken: async () => 'tok' } as never

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ accounts: [{ id: 'a' }], pending: [] }) }))
  global.fetch = fetchMock as unknown as typeof fetch
})
afterEach(() => jest.useRealTimers())

let n = 0
const ws = () => `ws-${++n}` // a key no earlier test has warmed

it('sends one request for everyone asking at once, and reuses it briefly', async () => {
  const id = ws()
  await Promise.all([fetchWorkspaceAccounts(user, id), fetchWorkspaceAccounts(user, id), fetchWorkspaceAccounts(user, id)])
  expect(fetchMock).toHaveBeenCalledTimes(1)

  await fetchWorkspaceAccounts(user, id)
  expect(fetchMock).toHaveBeenCalledTimes(1)

  jest.advanceTimersByTime(11_000)
  await fetchWorkspaceAccounts(user, id)
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('asks again when told the accounts changed, and tells the subscribers', async () => {
  const id = ws()
  const heard = jest.fn()
  const off = onAccountsChanged(heard)
  await fetchWorkspaceAccounts(user, id)
  await fetchWorkspaceAccounts(user, id, { fresh: true })
  await Promise.resolve()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(heard).toHaveBeenCalledTimes(1)
  off()
})

it('does not keep a failure', async () => {
  fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 500, json: async () => ({}) }))
  await expect(fetchOwnedAccounts({ uid: `u-${++n}`, getIdToken: async () => 't' } as never)).rejects.toThrow()
  const again = { uid: `u-${n}`, getIdToken: async () => 't' } as never
  await expect(fetchOwnedAccounts(again)).resolves.toEqual([{ id: 'a' }])
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('shares one cache across copies of the module, as Next.js chunks make them', async () => {
  const id = ws()
  await fetchWorkspaceAccounts(user, id)
  let copy: typeof import('@/lib/socials/workspace-accounts-client') | undefined
  jest.isolateModules(() => {
    copy = jest.requireActual<typeof import('@/lib/socials/workspace-accounts-client')>('@/lib/socials/workspace-accounts-client')
  })
  await copy!.fetchWorkspaceAccounts(user, id)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

// A page's first frame starts from an answer already in, so it is drawn at its
// final height instead of an empty state the accounts then push aside (#358).
describe('peekWorkspaceAccounts', () => {
  it('is null until an answer arrives, then the answer, until it is too old to reuse', async () => {
    const id = ws()
    expect(peekWorkspaceAccounts('u1', id)).toBeNull()
    prefetchWorkspaceAccounts(user, id)
    expect(peekWorkspaceAccounts('u1', id)).toBeNull()
    await fetchWorkspaceAccounts(user, id)
    expect(peekWorkspaceAccounts('u1', id)?.accounts.map((a) => a.id)).toEqual(['a'])
    expect(fetchMock).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(11_000)
    expect(peekWorkspaceAccounts('u1', id)).toBeNull()
  })

  it('has nothing for a read that failed, and the prefetch swallows the failure', async () => {
    const id = ws()
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 404, json: async () => ({}) }))
    prefetchWorkspaceAccounts(user, id)
    await new Promise((r) => setImmediate(r))
    expect(peekWorkspaceAccounts('u1', id)).toBeNull()
  })

  it('is null without a user or a workspace', () => {
    expect(peekWorkspaceAccounts(undefined, 'w')).toBeNull()
    expect(peekWorkspaceAccounts('u1', undefined)).toBeNull()
  })
})
