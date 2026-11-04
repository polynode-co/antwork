/**
 * A click in Slack acts only for an Antwork member of the workspace, matched
 * on the email Slack has for the clicker, with that member's own rights, and
 * only from the Slack workspace that was connected.
 */
type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const put = (col: string, id: string, d: Doc) => ((store[col] ??= {})[id] = d)
const ref = (col: string, id: string) => ({
  col,
  id,
  get: async () => ({ exists: !!store[col]?.[id], id, data: () => store[col]?.[id] }),
  update: async (d: Doc) => void put(col, id, { ...store[col][id], ...d }),
})
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (col: string) => ({ doc: (id: string) => ref(col, id) }),
    getAll: async (...refs: { col: string; id: string }[]) =>
      refs.map((r) => ({ exists: !!store[r.col]?.[r.id], id: r.id, data: () => store[r.col]?.[r.id] })),
  }),
  getAdminAuth: () => ({
    getUserByEmail: async (email: string) => {
      if (email === 'iker@antwork.io') return { uid: 'u1' }
      throw new Error('auth/user-not-found')
    },
  }),
}))
const canIn = jest.fn(async () => true)
jest.mock('@/lib/workspace-access', () => ({ canInWorkspace: (...a: unknown[]) => canIn(...(a as [])), isWorkspaceMember: async () => true }))
const publish = jest.fn(async () => ({ ok: true }))
jest.mock('@/lib/posts/publish-post', () => ({ publishPostById: (...a: unknown[]) => publish(...(a as [])), scheduleStoredPost: jest.fn() }))
jest.mock('@/lib/posts/approve-post', () => ({ approvePost: jest.fn(), requestChanges: jest.fn(), canDecideApproval: async () => false }))
jest.mock('@/lib/posts/delete-post', () => ({ deletePostWithCascade: jest.fn() }))
jest.mock('@/lib/posts/retry-post', () => ({ requeueFailedPost: jest.fn() }))
jest.mock('@/lib/posts/dispatch-guards', () => ({ dispatchRefusal: jest.fn() }))
jest.mock('@/lib/posts/next-slot', () => ({ resolveNextSlot: jest.fn() }))
const refresh = jest.fn(async () => {})
jest.mock('@/lib/slack/deliver', () => ({ refreshMessage: (...a: unknown[]) => refresh(...(a as [])) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => {}) }))

import { handleSlackInteraction } from '@/lib/slack/interactions'
import { sealSlackSecret } from '@/lib/slack/crypto'

const responses: Doc[] = []
let slackEmail = 'iker@antwork.io'

beforeAll(() => {
  process.env.MCP_CONNECT_SECRET = 'test-connect-secret'
})
beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  responses.length = 0
  publish.mockClear()
  canIn.mockClear()
  canIn.mockResolvedValue(true)
  slackEmail = 'iker@antwork.io'
  global.fetch = jest.fn(async (url: string, init: { body: unknown }) => {
    if (url.startsWith('https://hooks.slack.com/')) {
      responses.push(JSON.parse(String(init.body)))
      return { ok: true } as Response
    }
    // users.info goes form-encoded (Slack's read methods ignore a JSON body).
    expect(init.body).toBeInstanceOf(URLSearchParams)
    return { ok: true, status: 200, json: async () => ({ ok: true, user: { profile: { email: slackEmail } } }) } as unknown as Response
  }) as unknown as typeof fetch
  put('slack_connections', 'ws1', { workspaceId: 'ws1', kind: 'app', teamId: 'T1', secretSealed: sealSlackSecret('xoxb-test'), status: 'active' })
  put('slack_messages', 'm1', { workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'], channel: 'C1', ts: '1.2', state: 'open' })
  put('posts', 'p1', { workspaceId: 'ws1', status: 'draft', platform: 'linkedin' })
})

const click = (over: Doc = {}) =>
  handleSlackInteraction({
    type: 'block_actions',
    team: { id: 'T1' },
    user: { id: 'U1' },
    response_url: 'https://hooks.slack.com/actions/x',
    actions: [{ action_id: 'aw_publish', value: 'm1' }],
    ...over,
  })

it('a member publishes the draft through the shared engine, as a Slack send', async () => {
  expect(await click()).toEqual({ outcome: 'done' })
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', workspaceId: 'ws1', surface: 'slack', actorId: 'u1' }))
  expect(canIn).toHaveBeenCalledWith('u1', 'ws1', 'send_post')
  expect(refresh).toHaveBeenCalledWith('m1', expect.anything(), 'Publishing now by <@U1>')
})

it('a click from another Slack workspace does nothing', async () => {
  expect(await click({ team: { id: 'T2' } })).toEqual({ outcome: 'unknown_message' })
  expect(publish).not.toHaveBeenCalled()
})

it('someone without an Antwork account is told why, privately', async () => {
  slackEmail = 'stranger@example.com'
  expect(await click()).toEqual({ outcome: 'not_allowed' })
  expect(publish).not.toHaveBeenCalled()
  expect(responses[0]).toMatchObject({ response_type: 'ephemeral', replace_original: false })
})

it("a member whose role can't send is refused", async () => {
  canIn.mockResolvedValue(false)
  expect(await click()).toEqual({ outcome: 'not_allowed' })
  expect(publish).not.toHaveBeenCalled()
})

it('a draft already sent elsewhere is not sent twice', async () => {
  put('posts', 'p1', { workspaceId: 'ws1', status: 'scheduled', platform: 'linkedin' })
  expect(await click()).toEqual({ outcome: 'nothing_to_do' })
  expect(publish).not.toHaveBeenCalled()
})

it('a refusal from the engine is relayed, and nothing is marked done', async () => {
  publish.mockResolvedValueOnce({ ok: false, refusal: { kind: 'dispatch', refusal: { message: 'Over the 3000-character limit.' } } } as never)
  expect(await click()).toEqual({ outcome: 'refused' })
  expect(String(responses[0].text)).toContain('Over the 3000-character limit.')
  expect(refresh).toHaveBeenLastCalledWith('m1', expect.anything(), undefined)
})

it('a link button or an unknown action is ignored', async () => {
  expect(await click({ actions: [{ action_id: 'aw_open', value: 'm1' }] })).toEqual({ outcome: 'ignored' })
})
