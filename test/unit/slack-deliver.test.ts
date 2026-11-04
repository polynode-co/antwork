/**
 * The Slack pipeline: `queueSlack` (who gets a task), `deliverSlack` (post,
 * dedup by campaign, skip what was dealt with meanwhile, switch off on a
 * fatal Slack error).
 */
import { Timestamp } from 'firebase-admin/firestore'

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
const put = (col: string, id: string, d: Doc) => ((store[col] ??= {})[id] = d)

function docRef(col: string, id: string) {
  return {
    id,
    col,
    get: async () => ({ exists: !!store[col]?.[id], id, data: () => store[col]?.[id] }),
    set: async (d: Doc) => void put(col, id, { ...d }),
    update: async (d: Doc) => void put(col, id, { ...store[col][id], ...d }),
    delete: async () => void delete store[col]?.[id],
  }
}
function query(col: string, wheres: [string, string, unknown][] = []) {
  return {
    where: (f: string, op: string, v: unknown) => query(col, [...wheres, [f, op, v]]),
    limit: () => query(col, wheres),
    get: async () => ({
      docs: Object.entries(store[col] ?? {})
        .filter(([, d]) => wheres.every(([f, op, v]) => (op === 'array-contains' ? (d[f] as unknown[])?.includes(v) : d[f] === v)))
        .map(([id, d]) => ({ id, data: () => d })),
    }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (col: string) => ({ ...query(col), doc: (id: string) => docRef(col, id) }),
    getAll: async (...refs: { col: string; id: string }[]) =>
      refs.map((r) => ({ exists: !!store[r.col]?.[r.id], id: r.id, data: () => store[r.col]?.[r.id] })),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (r: ReturnType<typeof docRef>) => r.get(),
        set: (r: ReturnType<typeof docRef>, d: Doc) => void put(r.col, r.id, { ...d }),
        update: (r: ReturnType<typeof docRef>, d: Doc) => void put(r.col, r.id, { ...store[r.col][r.id], ...d }),
      }),
  }),
}))

const enqueue = jest.fn(async () => 'task-1')
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { enqueueSlackDelivery: (...a: unknown[]) => enqueue(...(a as [])) },
}))
const capture = jest.fn(async () => {})
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...(a as [])) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { deliverSlack, queueSlack, slackMessageId } from '@/lib/slack/deliver'
import { forgetSlackConnection } from '@/lib/slack/connection'
import { sealSlackSecret } from '@/lib/slack/crypto'

const slackCalls: { url: string; body: Doc }[] = []
let slackAnswer: Doc = { ok: true, channel: 'C1', ts: '111.222' }

beforeAll(() => {
  process.env.MCP_CONNECT_SECRET = 'test-connect-secret'
  process.env.APP_URL = 'https://antwork.io'
})

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  enqueue.mockClear()
  capture.mockClear()
  slackCalls.length = 0
  slackAnswer = { ok: true, channel: 'C1', ts: '111.222' }
  forgetSlackConnection('ws1')
  global.fetch = jest.fn(async (url: string, init: { body: string }) => {
    slackCalls.push({ url, body: JSON.parse(init.body) })
    return { ok: true, status: 200, json: async () => slackAnswer } as unknown as Response
  }) as unknown as typeof fetch
  put('workspaces', 'ws1', { name: 'Antwork', ownerId: 'owner1' })
  put('social_accounts', 'a1', { platform: 'linkedin', accountHandle: 'iker' })
})

const connect = (over: Doc = {}) =>
  put('slack_connections', 'ws1', {
    workspaceId: 'ws1',
    kind: 'app',
    secretSealed: sealSlackSecret('xoxb-test'),
    teamId: 'T1',
    channelId: 'C1',
    events: ['drafts', 'approvals', 'failures', 'reconnects'],
    status: 'active',
    failingSince: null,
    ...over,
  })
const draft = (id: string, over: Doc = {}) =>
  put('posts', id, { workspaceId: 'ws1', accountId: 'a1', platform: 'linkedin', status: 'draft', content: { text: `post ${id}` }, ...over })

describe('queueSlack', () => {
  it('queues nothing for a workspace without Slack', async () => {
    await queueSlack('drafts', 'ws1', { postIds: ['p1'] }, 300)
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('queues a task, delayed, when the connection wants the event', async () => {
    connect()
    await queueSlack('drafts', 'ws1', { postIds: ['p1'] }, 300)
    expect(enqueue).toHaveBeenCalledWith({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 300)
  })

  it('skips an event the workspace switched off (published is off by default)', async () => {
    connect()
    await queueSlack('published', 'ws1', { postIds: ['p1'] })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('never throws, even when Cloud Tasks does', async () => {
    connect()
    enqueue.mockRejectedValueOnce(new Error('queue down'))
    await expect(queueSlack('failure', 'ws1', { postIds: ['p1'] })).resolves.toBeUndefined()
  })
})

describe('deliverSlack', () => {
  it('posts a waiting draft with its buttons and remembers where', async () => {
    connect()
    draft('p1')
    const out = await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 1)
    expect(out).toEqual({ retry: false, outcome: 'posted' })
    expect(slackCalls[0].url).toBe('https://slack.com/api/chat.postMessage')
    expect(JSON.stringify(slackCalls[0].body)).toContain('aw_publish')
    expect(store.slack_messages[slackMessageId('ws1', 'drafts', 'p1')]).toMatchObject({ channel: 'C1', ts: '111.222', state: 'open' })
  })

  it('posts nothing for a draft the user already sent from the chat', async () => {
    connect()
    draft('p1', { status: 'scheduled' })
    expect(await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 1)).toEqual({ retry: false, outcome: 'skipped' })
    expect(slackCalls).toHaveLength(0)
  })

  it('a post on several networks is one message, and a second task updates it instead of posting again', async () => {
    connect()
    draft('p1', { campaignId: 'c1' })
    draft('p2', { campaignId: 'c1', platform: 'x' })
    await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 1)
    expect(store.slack_messages[slackMessageId('ws1', 'drafts', 'c1')].postIds).toEqual(['p1', 'p2'])
    const again = await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p2'] }, 1)
    expect(again.outcome).toBe('updated')
    expect(slackCalls.map((c) => c.url)).toEqual(['https://slack.com/api/chat.postMessage', 'https://slack.com/api/chat.update'])
  })

  it('a webhook connection posts to the hooks.slack.com URL with links only', async () => {
    connect({ kind: 'webhook', secretSealed: sealSlackSecret('https://hooks.slack.com/services/T/B/x'), channelId: null })
    global.fetch = jest.fn(async (url: string, init: { body: string }) => {
      slackCalls.push({ url, body: JSON.parse(init.body) })
      return { ok: true, status: 200, text: async () => 'ok' } as unknown as Response
    }) as unknown as typeof fetch
    draft('p1')
    await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 1)
    expect(slackCalls[0].url).toBe('https://hooks.slack.com/services/T/B/x')
    expect(JSON.stringify(slackCalls[0].body)).not.toContain('aw_publish')
  })

  it('a removed app switches the connection off and gives the claim back', async () => {
    connect()
    draft('p1')
    slackAnswer = { ok: false, error: 'token_revoked' }
    const out = await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 1)
    expect(out).toEqual({ retry: false, outcome: 'failed' })
    expect(store.slack_connections.ws1).toMatchObject({ status: 'disabled' })
    expect(String(store.slack_connections.ws1.lastError)).toContain('Turned off')
    expect(store.slack_messages?.[slackMessageId('ws1', 'drafts', 'p1')]).toBeUndefined()
    expect(capture).toHaveBeenCalledWith('owner1', 'slack_connection_disabled', expect.objectContaining({ code: 'token_revoked' }))
  })

  it("Slack's rate limit is retried on the queue's backoff", async () => {
    connect()
    draft('p1')
    slackAnswer = { ok: false, error: 'ratelimited' }
    expect(await deliverSlack({ workspaceId: 'ws1', kind: 'drafts', postIds: ['p1'] }, 1)).toEqual({ retry: true, outcome: 'failed' })
    expect(store.slack_connections.ws1.status).toBe('active')
  })

  it('an account that needs reconnecting is posted at most once a day', async () => {
    connect()
    expect((await deliverSlack({ workspaceId: 'ws1', kind: 'reconnect', accountId: 'a1' }, 1)).outcome).toBe('posted')
    expect((await deliverSlack({ workspaceId: 'ws1', kind: 'reconnect', accountId: 'a1' }, 1)).outcome).toBe('skipped')
    store.slack_messages[slackMessageId('ws1', 'reconnect', 'a1')].postedAt = Timestamp.fromMillis(Date.now() - 25 * 3600_000)
    expect((await deliverSlack({ workspaceId: 'ws1', kind: 'reconnect', accountId: 'a1' }, 1)).outcome).toBe('posted')
  })
})
