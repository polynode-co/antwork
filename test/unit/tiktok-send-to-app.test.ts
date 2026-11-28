/**
 * The per-post TikTok choice to send the video to the creator's TikTok app and
 * finish it there (#3573): TikTok's "upload to inbox"
 * flow. Every surface takes it, none asks a Direct Post choice with it, and a
 * post sent this way is never shown or counted as published.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import type { ScheduledPost } from '@/types/database'
import { resolveTikTokDispatch, storedTikTokChoice } from '@/lib/platforms/tiktok/dispatch-settings'
import { rememberTikTokSettings } from '@/lib/platforms/tiktok/last-settings'
import { loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server'
import { checkPlatformSettingsForPublish } from '@/lib/posts/post-readiness'
import { tiktokAccountsNeedingSettings, tiktokAnswerComplete } from '@/lib/posts/bulk-tiktok'
import { campaignTikTokSettings } from '@/lib/api-v1/send'
import { getPostOverallStatus } from '@/components/posts/shared/table-utils'
import { goesOutAt, needsYou } from '@/components/posts/shared/post-sections'
import { postQuickActions } from '@/components/posts/shared/quick-actions'
import { calendarStatus, campaignStatusOf } from '@/components/calendar/calendar-posts'
import { isStatusShown } from '@/components/calendar/calendar-status'
import { detailsStatus } from '@/components/posts/details/post-view'
import { draftState } from '@/components/posts/ideas/idea-model'
import { POST_STATUSES } from '@/lib/api-v1/constants'
import { agentPost } from '@/lib/posts/agent-post-reads'
import { sentToAppUpdate } from '@/lib/platforms/tiktok/sent-to-app'
import { canEditOrDeletePost } from '@/lib/utils'
import { isTikTokPublishId } from '@/lib/platforms/tiktok/post-url'
import { tiktokVideoIdNeedsResolving } from '@/lib/services/metrics-refresh-service'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(), getAdminStorage: jest.fn() }))
jest.mock('@/lib/platforms/tiktok/last-settings', () => ({
  TIKTOK_LAST_SETTINGS_FIELD: 'tiktokLastSettings',
  rememberTikTokSettings: jest.fn(async () => undefined),
}))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({ loadTikTokCreatorInfo: jest.fn() }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map()) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>

const post = { platform: 'tiktok', accountId: 'acc_tt', content: { text: 'Hi', mediaUrls: ['https://x.test/v.mp4'] } }

function dispatch(settings: unknown, over: Loose = {}) {
  return resolveTikTokDispatch({
    postId: 'p1',
    post: { ...post, ...over },
    workspaceId: 'ws1',
    settings,
    caller: 'mcp',
    account: { platform: 'tiktok' },
  })
}

beforeEach(() => jest.clearAllMocks())

describe('a chat or API send with {sendToApp: true}', () => {
  it('goes without creator info and stores the choice on this post only', async () => {
    const out = (await dispatch({ sendToApp: true })) as Loose
    expect(out.ok).toBe(true)
    expect(out.platformMetadata).toEqual({ acc_tt: { sendToApp: true } })
    // No Direct Post choice to check, and never the account's usual settings.
    expect(loadTikTokCreatorInfo).not.toHaveBeenCalled()
    expect(rememberTikTokSettings).not.toHaveBeenCalled()
  })

  it('refuses a Direct Post choice sent with it, nothing posted', async () => {
    const out = (await dispatch({ sendToApp: true, privacyLevel: 'SELF_ONLY' })) as Loose
    expect(out.ok).toBe(false)
    expect(out.refusal.error).toBe('tiktok_choices_needed')
    expect(out.refusal.message).toContain('Nothing was posted')
    expect(loadTikTokCreatorInfo).not.toHaveBeenCalled()
  })

  it('a post the owner set to send to the app needs no settings at send time', async () => {
    const stored = { platformMetadata: { acc_tt: { sendToApp: true } } }
    expect(storedTikTokChoice({ ...post, ...stored })).toBe(true)
    const out = (await dispatch(undefined, stored)) as Loose
    expect(out).toMatchObject({ ok: true, platformMetadata: null })
    expect(checkPlatformSettingsForPublish('tiktok', { accountId: 'acc_tt', ...stored })).toBeNull()
  })

  it('a post with neither choice still needs the audience', () => {
    expect(storedTikTokChoice(post)).toBe(false)
    expect(checkPlatformSettingsForPublish('tiktok', { accountId: 'acc_tt', platformMetadata: {} })).toMatchObject({
      error: 'tiktok_privacy_required',
    })
  })

  it('one answer covers TikTok posts on several accounts, as it carries no account\'s choices', () => {
    const snap = (id: string, accountId: string) => ({ id, data: () => ({ platform: 'tiktok', accountId }) })
    const snaps = [snap('a', 'acc1'), snap('b', 'acc2')] as never
    expect(campaignTikTokSettings(snaps, { sendToApp: true })).toEqual({
      ok: true,
      settings: { a: { sendToApp: true }, b: { sendToApp: true } },
    })
    expect(campaignTikTokSettings(snaps, { privacyLevel: 'SELF_ONLY' }).ok).toBe(false)
  })
})

describe('the composer takes it as the account\'s answer', () => {
  // The components are TSX this suite does not load; their rules are read from source.
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('the panel offers the toggle, and with it on hides every Direct Post choice', () => {
    const panel = read('src/components/workspace/compose/tiktok-options-fields.tsx')
    expect(panel).toContain("t('tiktokSendToApp')")
    expect(panel).toContain('onChange({ sendToApp: checked })')
    // The Direct Post fields sit in the branch shown only when it is off.
    expect(panel.indexOf('{sendToApp ? (')).toBeLessThan(panel.indexOf("t('whoCanSeeThis')"))
  })

  it('the Options tab asks for nothing more once it is on, and the editor keeps it through a save', () => {
    expect(read('src/components/workspace/compose/platform-option.tsx')).toContain("config?.sendToApp !== true")
    const editor = read('src/hooks/use-post-editor.ts')
    expect(editor).toContain('if (config?.sendToApp) metadata.sendToApp = true')
    expect(editor).toContain('m.sendToApp !== undefined')
  })
})

describe('the Drafts tab batch takes it as a complete answer', () => {
  it('needs nothing else, and a draft already set to it is not asked', () => {
    expect(tiktokAnswerComplete({ sendToApp: true })).toBe(true)
    expect(tiktokAnswerComplete({})).toBe(false)
    expect(
      tiktokAccountsNeedingSettings([
        { platform: 'tiktok', accountId: 'a1', platformMetadata: { a1: { sendToApp: true } } },
        { platform: 'tiktok', accountId: 'a2', platformMetadata: {} },
      ]),
    ).toEqual([{ accountId: 'a2', drafts: 1 }])
  })
})

function waiting(over: Partial<ScheduledPost> = {}): ScheduledPost {
  return {
    id: 'p1',
    workspaceId: 'ws',
    status: 'waiting_in_app',
    platform: 'tiktok',
    accountId: 'acc_tt',
    scheduledFor: new Date('2026-11-28T10:00:00Z'),
    sentToAppAt: new Date('2026-11-28T10:01:00Z'),
    createdAt: new Date('2026-11-27T10:00:00Z'),
    updatedAt: new Date('2026-11-28T10:01:00Z'),
    content: { text: 'Hi' },
    platformStatus: { tiktok: { status: 'sent_to_app', publishId: 'v_inbox_file~1' } },
    ...over,
  } as ScheduledPost
}

describe('a post waiting in the TikTok app is never shown or counted as published', () => {
  it('reads as its own state everywhere a post status shows', () => {
    const p = waiting()
    expect(getPostOverallStatus(p)).toBe('waiting_in_app')
    expect(detailsStatus(p)).toBe('waiting_in_app')
    expect(calendarStatus(p)).toBe('waiting_in_app')
    expect(draftState(p)).toBe('inTikTok')
    expect(POST_STATUSES).toContain('waiting_in_app')
  })

  it('asks for the person in Needs you, dated when it was sent', () => {
    expect(needsYou(waiting())).toBe(true)
    expect(goesOutAt(waiting())?.toISOString()).toBe('2026-11-28T10:01:00.000Z')
  })

  it('get_post / list_posts read it with what the user still has to do', () => {
    const read = agentPost('p1', { workspaceId: 'ws', status: 'waiting_in_app', platform: 'tiktok', content: { text: 'Hi' } }) as Loose
    expect(read.status).toBe('waiting_in_app')
    expect(read.nextStep).toContain('Not published')
    expect(read.nextStep).toContain('TikTok app')
    expect(agentPost('p2', { workspaceId: 'ws', status: 'published', platform: 'tiktok', content: { text: 'Hi' } })).not.toHaveProperty('nextStep')
  })

  it('cannot be edited or sent again, only copied or deleted', () => {
    expect(postQuickActions(waiting())).toEqual(['duplicate', 'delete'])
    expect(canEditOrDeletePost(waiting())).toBe(false)
  })

  it('the calendar always draws it and ranks it above scheduled and published versions', () => {
    expect(isStatusShown('waiting_in_app', ['scheduled', 'published', 'draft'])).toBe(true)
    expect(campaignStatusOf(['published', 'waiting_in_app', 'scheduled'])).toBe('waiting_in_app')
  })
})

describe('the publish worker records it as waiting, never as published', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
  const branch = route.slice(route.indexOf('if (result?.sentToApp'), route.indexOf('// Success — write a flat platformStatus'))

  it('writes waiting_in_app with its publish id, before and apart from the published write', () => {
    expect(branch.length).toBeGreaterThan(0)
    expect(branch).toContain("status: 'waiting_in_app'")
    expect(branch).toContain("status: 'sent_to_app'")
    expect(branch).toContain('sentToAppAt')
    expect(branch).toContain('return NextResponse.json')
  })

  it('sends none of what a published post sends: no publishedAt, first comment, post_published or webhook', () => {
    for (const absent of ['publishedAt', 'postFirstComment', 'POST_PUBLISHED', 'emitPostEvent', 'queueEarlyReads', 'countPublishedPosts']) {
      expect(branch).not.toContain(absent)
    }
    expect(branch).toContain('EVENTS.TIKTOK_SENT_TO_APP')
  })

  it('the 6-hourly metrics cron settles the waiting posts', () => {
    const cron = readFileSync(join(process.cwd(), 'src/app/api/cron/refresh-metrics/route.ts'), 'utf8')
    expect(cron).toContain('await settleSentToAppPosts()')
  })
})

describe('once the creator acts on it in the TikTok app (the 6-hourly check)', () => {
  const now = { toMillis: () => 1 } as never

  it('posted there: published, with the video and its link once TikTok gives them', () => {
    const posted = sentToAppUpdate({ status: 'PUBLISH_COMPLETE', videoId: '7611111111111111123', failReason: null }, 'v_inbox_file~1', now)
    expect(posted?.kind).toBe('posted')
    expect(posted?.update).toMatchObject({
      status: 'published',
      'platformStatus.tiktok': {
        status: 'success',
        postId: '7611111111111111123',
        publishId: 'v_inbox_file~1',
        publishedUrl: 'https://www.tiktok.com/@/video/7611111111111111123',
        videoIdExact: true,
      },
    })
  })

  it('posted but not public yet: published with the publish id, for the metrics refresh to resolve', () => {
    const posted = sentToAppUpdate({ status: 'PUBLISH_COMPLETE', videoId: null, failReason: null }, 'v_inbox_file~1', now)
    expect(posted?.update['platformStatus.tiktok']).toEqual({ status: 'success', postId: 'v_inbox_file~1', publishId: 'v_inbox_file~1' })
    // An inbox publish id is still a publish id, never read as a video id.
    expect(isTikTokPublishId('v_inbox_file~v2.123456789')).toBe(true)
    expect(tiktokVideoIdNeedsResolving('v_inbox_file~1', { publishId: 'v_inbox_file~1' })).toBe(true)
  })

  it('refused by TikTok: failed with its reason', () => {
    const failed = sentToAppUpdate({ status: 'FAILED', videoId: null, failReason: 'file_format_check_failed' }, 'v_inbox_file~1', now)
    expect(failed?.kind).toBe('failed')
    expect(failed?.update).toMatchObject({ status: 'failed', errorMessage: 'TikTok upload failed: file_format_check_failed' })
  })

  it('still in the inbox: keeps waiting', () => {
    expect(sentToAppUpdate({ status: 'SEND_TO_USER_INBOX', videoId: null, failReason: null }, 'v_inbox_file~1', now)).toBeNull()
  })
})
