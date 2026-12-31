/**
 * Per-upload consent for YouTube (`platforms/youtube/consent.ts`,
 * `posts/youtube-send-gate.ts`, `platforms/youtube/approve-youtube.ts`).
 *
 * - A YouTube schedule or publish without a consent for that exact version is
 *   refused with the summary (AI) or held for the owner (routines, repeats).
 * - The AI's yes, the composer's click and the Approve page each record one,
 *   with its source.
 * - A change to the video, title, description, visibility, made-for-kids or
 *   disclosure voids it; a new time keeps it.
 * - The REST API never reaches YouTube.
 * - Other platforms pass untouched.
 */

type Doc = Record<string, unknown>
let posts: Record<string, Doc>
let consents: Doc[]

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id?: string) => {
        const docId = id ?? `new-${Object.keys(posts).length + consents.length + 1}`
        return {
          id: docId,
          get: async () => ({ id: docId, exists: docId in posts, data: () => posts[docId] }),
          set: async (fields: Doc) => {
            if (name === 'youtube_consents') consents.push({ id: docId, ...fields })
            else posts[docId] = { ...(posts[docId] ?? {}), ...fields }
          },
          update: async (fields: Doc) => {
            const next = { ...(posts[docId] ?? {}) }
            for (const [k, v] of Object.entries(fields)) {
              if (k.includes('.')) {
                const [a, b] = k.split('.')
                next[a] = { ...((next[a] as Doc) ?? {}), [b]: v }
              } else next[k] = v
            }
            posts[docId] = next
          },
        }
      },
    }),
  }),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map([['https://cdn/x/clip.mp4', 61]])) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { cancelScheduledPost: jest.fn(async () => undefined) } }))
jest.mock('@/lib/platforms/youtube/consent-notify', () => ({ notifyYouTubeConsentPending: jest.fn(async () => true) }))
jest.mock('@/lib/youtube-uploads/switch', () => ({ youtubePageEnabled: jest.fn(() => false) }))
jest.mock('@/lib/youtube-uploads/approver', () => ({ ownsYouTubeApproval: jest.fn(async (uid: string) => uid === 'owner-1') }))

import { youtubePageEnabled } from '@/lib/youtube-uploads/switch'
import { ownsYouTubeApproval } from '@/lib/youtube-uploads/approver'
import { youtubeSendGate } from '@/lib/posts/youtube-send-gate'
import {
  hasValidYouTubeConsent,
  holdForYouTubeConsent,
  recordYouTubeConsent,
  youtubeConsentLost,
  youtubeConsentVersion,
  youtubeConsentWrite,
} from '@/lib/platforms/youtube/consent'
import { agentYouTubeOptions } from '@/lib/platforms/youtube/consent-input'
import { isPostingGuardRefusal, postingGuardRefusalPayload } from '@/lib/posts/posting-guards'
import { captureServer } from '@/lib/server-analytics'
import { notifyYouTubeConsentPending } from '@/lib/platforms/youtube/consent-notify'

const AT = new Date(Date.now() + 24 * 60 * 60 * 1000)

function youtubePost(extra: Doc = {}): Doc {
  return {
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    platform: 'youtube',
    accountId: 'yt-1',
    status: 'draft',
    content: { text: 'A video about bread', mediaUrls: ['https://cdn/x/clip.mp4'] },
    platformMetadata: { 'yt-1': { title: 'Bread', privacyStatus: 'unlisted', madeForKids: false, playlist: 'Baking' } },
    ...extra,
  }
}

function gate(postId: string, surface: Parameters<typeof youtubeSendGate>[0]['surface'], options?: Parameters<typeof youtubeSendGate>[0]['options']) {
  return youtubeSendGate({ postId, workspaceId: 'ws-1', ownerId: 'owner-1', fields: {}, surface, deliverAt: AT, actorId: 'user-1', options })
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    if (isPostingGuardRefusal(error)) return error
    throw error
  }
  throw new Error('expected a refusal')
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(youtubePageEnabled as jest.Mock).mockReturnValue(false)
  posts = { y1: youtubePost(), li: { ...youtubePost(), platform: 'linkedin' } }
  consents = []
})

describe('the version a consent is for', () => {
  it('changes with the video, title, description, visibility, made-for-kids and disclosure', () => {
    const base = youtubePost()
    const v = youtubeConsentVersion(base)
    const meta = (m: Doc) => ({ ...base, platformMetadata: { 'yt-1': { ...(base.platformMetadata as Record<string, Doc>)['yt-1'], ...m } } })
    expect(youtubeConsentVersion({ ...base, content: { text: 'A video about bread', mediaUrls: ['https://cdn/x/other.mp4'] } })).not.toBe(v)
    expect(youtubeConsentVersion(meta({ title: 'Rye' }))).not.toBe(v)
    expect(youtubeConsentVersion(meta({ description: 'New description' }))).not.toBe(v)
    expect(youtubeConsentVersion(meta({ privacyStatus: 'public' }))).not.toBe(v)
    expect(youtubeConsentVersion(meta({ madeForKids: true }))).not.toBe(v)
    expect(youtubeConsentVersion(meta({ containsSyntheticMedia: true }))).not.toBe(v)
  })

  it('keeps the yes on a new time', () => {
    const consented = { ...youtubePost(), youtubeConsent: { versionHash: youtubeConsentVersion(youtubePost()) } }
    const moved = { ...consented, scheduledFor: new Date(AT.getTime() + 3_600_000) }
    expect(hasValidYouTubeConsent(moved)).toBe(true)
    expect(youtubeConsentLost(consented, moved)).toBe(false)
  })

  it('voids the yes on a content change', () => {
    const consented = { ...youtubePost(), youtubeConsent: { versionHash: youtubeConsentVersion(youtubePost()) } }
    const edited = { ...consented, content: { text: 'A different video', mediaUrls: ['https://cdn/x/clip.mp4'] } }
    expect(hasValidYouTubeConsent(edited)).toBe(false)
    expect(youtubeConsentLost(consented, edited)).toBe(true)
  })
})

describe('youtubeSendGate', () => {
  it('refuses the AI without a yes, with the summary to show', async () => {
    const error = await refusal(gate('y1', 'internal_schedule', { onMissing: 'refuse' }))
    expect(error.code).toBe('youtube_consent_needed')
    const payload = postingGuardRefusalPayload(error) as unknown as {
      message: string
      youtubeConsentNeeded: { posts: Doc[]; approveUrl: string }
    }
    // Both ways to say yes, for every caller: some AI apps' tools have no `youtube_consent`.
    expect(payload.message).toContain('`approveUrl`')
    expect(payload.message).toContain('youtube_consent=')
    expect(payload.message).not.toContain('no person')
    const summary = payload.youtubeConsentNeeded.posts[0]
    expect(summary).toMatchObject({
      postId: 'y1',
      title: 'Bread',
      visibility: 'unlisted',
      madeForKids: false,
      alteredOrSyntheticContent: null,
      playlist: 'Baking',
      scheduledFor: AT.toISOString(),
    })
    expect(summary.video).toEqual([{ fileName: 'clip.mp4', url: 'https://cdn/x/clip.mp4', durationSec: 61 }])
    expect(payload.youtubeConsentNeeded.approveUrl).toContain('/workspace/ws-1/youtube-approval?posts=y1')
  })

  it('records the AI chat yes with its source and client', async () => {
    const options = agentYouTubeOptions({ youtubeConsent: { userConsented: true, client: 'claude', batchSize: 3 }, routineId: null, actorId: 'user-1' })
    const result = await gate('y1', 'internal_publish', options)
    expect(result && 'write' in result && result.write.field).toMatchObject({ source: 'chat', userId: 'user-1', client: 'claude' })
    await recordYouTubeConsent('y1', 'ws-1', (result as { write: ReturnType<typeof youtubeConsentWrite> }).write)
    expect(consents[0]).toMatchObject({ postId: 'y1', source: 'chat', client: 'claude', userId: 'user-1' })
    expect(captureServer).toHaveBeenCalledWith('user-1', 'youtube_consent_given', expect.objectContaining({ source: 'chat', posts_count: 3 }))
  })

  it('takes a consent already given for this version as it is', async () => {
    posts.y1 = { ...posts.y1, youtubeConsent: { versionHash: youtubeConsentVersion(posts.y1) } }
    expect(await gate('y1', 'internal_schedule', { onMissing: 'refuse' })).toBeNull()
  })

  it('counts the composer click as the yes', async () => {
    const result = await gate('y1', 'web_create')
    expect(result && 'write' in result && result.write.field.source).toBe('composer')
    const retry = await gate('y1', 'web_retry')
    expect(retry && 'write' in retry && retry.write.field.source).toBe('composer')
  })

  it('counts the Approve page as the yes', async () => {
    const result = await gate('y1', 'approval_app')
    expect(result && 'write' in result && result.write.field.source).toBe('app')
  })

  it('with the YouTube page on, a person\'s click counts only from the owner or whoever connected the channel', async () => {
    ;(youtubePageEnabled as jest.Mock).mockReturnValue(true)
    expect(await refusal(gate('y1', 'web_create'))).toMatchObject({ code: 'youtube_approver_only' })
    expect(ownsYouTubeApproval).toHaveBeenCalledWith('user-1', 'ws-1', 'yt-1')
    ;(ownsYouTubeApproval as jest.Mock).mockResolvedValueOnce(true)
    expect(await gate('y1', 'web_create')).toHaveProperty('write')
    // The yes given in an AI chat is as it was.
    const chat = await gate('y1', 'internal_publish', agentYouTubeOptions({ youtubeConsent: { userConsented: true }, routineId: null, actorId: 'user-1' }))
    expect(chat && 'write' in chat && chat.write.field.source).toBe('chat')
  })

  it('holds a routine\'s YouTube post for the owner, and never sends it', async () => {
    const options = agentYouTubeOptions({ youtubeConsent: { userConsented: true }, routineId: 'r-1', actorId: 'user-1' })
    expect(options).toEqual({ onMissing: 'hold' })
    expect(await gate('y1', 'internal_publish', options)).toEqual({ hold: 'routine' })
  })

  it('holds Antwork\'s own sends (a repeat, the retry cron) instead of sending them', async () => {
    expect(await gate('y1', 'recurrence')).toEqual({ hold: 'recurrence' })
    expect(await gate('y1', 'internal_retry')).toEqual({ hold: 'automatic' })
  })

  it('refuses the REST API, even with a consent', async () => {
    posts.y1 = { ...posts.y1, youtubeConsent: { versionHash: youtubeConsentVersion(posts.y1) } }
    for (const surface of ['api_create', 'api_publish', 'api_schedule', 'api_retry', 'api_update'] as const) {
      expect((await refusal(gate('y1', surface))).code).toBe('youtube_not_available_via_api')
    }
  })

  it('refuses a Slack button or a client link without a yes', async () => {
    expect((await refusal(gate('y1', 'slack'))).code).toBe('youtube_consent_needed')
    expect((await refusal(gate('y1', 'approval_client_link'))).code).toBe('youtube_consent_needed')
  })

  it('leaves every other platform alone', async () => {
    expect(await gate('li', 'internal_publish', { onMissing: 'refuse' })).toBeNull()
    expect(await gate('li', 'api_publish')).toBeNull()
    expect(
      await youtubeSendGate({ workspaceId: 'ws-1', ownerId: 'o', fields: { platform: 'x' }, surface: 'api_create', deliverAt: AT }),
    ).toBeNull()
  })
})

describe('holdForYouTubeConsent', () => {
  it('writes pending_approval of kind youtube_consent with the time asked for, and tells the owner', async () => {
    posts.y1 = { ...posts.y1, cloudTaskName: 'task-1' }
    await holdForYouTubeConsent({
      postId: 'y1', workspaceId: 'ws-1', ownerId: 'owner-1', requestedBy: 'owner-1', deliverAt: AT, publishNow: false, fields: {}, reason: 'routine',
    })
    expect(posts.y1).toMatchObject({ status: 'pending_approval', approval: { state: 'pending', kind: 'youtube_consent', intent: { kind: 'at', at: AT.toISOString() } } })
    expect(captureServer).toHaveBeenCalledWith('owner-1', 'youtube_consent_requested', expect.objectContaining({ reason: 'routine' }))
    expect(notifyYouTubeConsentPending).toHaveBeenCalledWith('ws-1')
  })
})
