/**
 * The calendar iframe reads the account list off the tool result that
 * opened it instead of calling `list_social_accounts`.
 *
 * It (and the since-deleted posts-table) waited a fixed 250ms for it. The host only pushes that result after the
 * `ui/initialize` handshake, which takes longer, so the timer won on every
 * mount and the call happened anyway — again and again from one user's
 * `create_campaign` results, the seed unread in each. The wait is now for the
 * result itself.
 */

type Observer = (params: unknown) => void

let observer: Observer | undefined

jest.mock('../../agent-service/app/mcp/apps/_shared/ui-bridge', () => ({
  observeToolResult: (fn: Observer) => {
    observer = fn
  },
}))

const result = (structuredContent: Record<string, unknown>) => ({ structuredContent })

async function freshModule() {
  jest.resetModules()
  observer = undefined
  return import('../../agent-service/app/mcp/apps/_shared/seeded-accounts')
}

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

it('waits past 250ms for a result that arrives late, and uses its accounts', async () => {
  const { awaitSeededAccounts } = await freshModule()
  const pending = awaitSeededAccounts()

  jest.advanceTimersByTime(1200) // the handshake
  observer!(result({ workspaceAccounts: [{ id: 'a1', platform: 'x' }] }))

  await expect(pending).resolves.toEqual([{ id: 'a1', platform: 'x' }])
})

it('resolves null at once when the result carries no accounts, so the caller fetches without waiting', async () => {
  const { awaitSeededAccounts } = await freshModule()
  const pending = awaitSeededAccounts()

  observer!(result({ posts: [] }))

  await expect(pending).resolves.toBeNull()
  // A later caller does not wait either.
  await expect(awaitSeededAccounts()).resolves.toBeNull()
})

it('falls back to null when no result ever comes', async () => {
  const { awaitSeededAccounts } = await freshModule()
  const pending = awaitSeededAccounts()

  jest.advanceTimersByTime(5000)

  await expect(pending).resolves.toBeNull()
})
