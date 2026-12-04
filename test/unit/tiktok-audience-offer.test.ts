/**
 * A TikTok post with no audience chosen, refused from the Posts list, the
 * post's page, the schedule dialog, the calendar or the attention panel: the
 * toast says it in the web app's words (not the server's sentence, written for
 * an AI assistant) and its action opens the post in the composer with its
 * settings open, where the person chooses the audience.
 */
const toastError = jest.fn()
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: (...args: unknown[]) => toastError(...args) } }))

import en from '@/messages/en.json'
import es from '@/messages/es.json'
import {
  TIKTOK_AUDIENCE_CODE,
  offerTikTokAudience,
  rewordTikTokAudience,
  tiktokAudienceHref,
  tiktokAudienceRefusal,
} from '@/components/posts/shared/tiktok-audience-offer'
import { readBatchAnswer, readBatchByVersion } from '@/components/posts/details/version-set'

const assign = jest.fn()
;(globalThis as { window?: unknown }).window = { location: { assign } }

const SERVER_SENTENCE = 'TikTok will not accept this post without an audience setting, chosen by the account owner.'
const WEB = en.posts.details.tiktokAudience

beforeEach(() => {
  toastError.mockReset()
  assign.mockReset()
})

describe('tiktokAudienceRefusal', () => {
  it("reads one post's answer from the update and retry routes, naming the post sent", () => {
    expect(tiktokAudienceRefusal({ error: SERVER_SENTENCE, code: TIKTOK_AUDIENCE_CODE }, 'p1')).toBe('p1')
    expect(tiktokAudienceRefusal({ error: TIKTOK_AUDIENCE_CODE }, 'p1')).toBe('p1')
  })

  it("names the refused version of a several-post answer, not the one the page shows", () => {
    const body = {
      success: true,
      results: [
        { postId: 'a', success: true },
        { postId: 'b', success: false, error: SERVER_SENTENCE, code: TIKTOK_AUDIENCE_CODE },
      ],
    }
    expect(tiktokAudienceRefusal(body, 'a')).toBe('b')
  })

  it('is null for any other refusal or body', () => {
    expect(tiktokAudienceRefusal({ error: 'nope', code: 'post_quota_exceeded' }, 'p1')).toBeNull()
    expect(tiktokAudienceRefusal({ results: [{ postId: 'a', success: false, code: 'media_required' }] }, 'a')).toBeNull()
    expect(tiktokAudienceRefusal(null, 'p1')).toBeNull()
    expect(tiktokAudienceRefusal({ code: TIKTOK_AUDIENCE_CODE })).toBeNull()
  })
})

describe('rewordTikTokAudience', () => {
  it("replaces this refusal's sentence, top level and per row, and keeps the code", () => {
    const body = {
      success: false,
      error: SERVER_SENTENCE,
      code: TIKTOK_AUDIENCE_CODE,
      results: [
        { postId: 'a', success: false, error: SERVER_SENTENCE, code: TIKTOK_AUDIENCE_CODE },
        { postId: 'b', success: false, error: 'Pick a board', code: 'pinterest_board_required' },
      ],
    }
    const out = rewordTikTokAudience(body, WEB)
    expect(out.error).toBe(WEB)
    expect(readBatchAnswer(out).reason).toBe(WEB)
    expect(readBatchByVersion(out, ['a', 'b'], { a: 'TikTok', b: 'Pinterest' }).refused).toEqual([
      { label: 'TikTok', reason: WEB },
      { label: 'Pinterest', reason: 'Pick a board' },
    ])
    expect(tiktokAudienceRefusal(out, 'a')).toBe('a')
  })

  it('leaves any other answer as it came', () => {
    const body = { success: false, error: 'Pick a board', code: 'pinterest_board_required' }
    expect(rewordTikTokAudience(body, WEB)).toEqual(body)
    expect(rewordTikTokAudience(null, WEB)).toBeNull()
  })
})

describe('offerTikTokAudience', () => {
  it('opens the post in the composer with its settings open', () => {
    expect(tiktokAudienceHref('w1', 'p1')).toBe('/workspace/w1/compose?postId=p1&focus=settings')
    offerTikTokAudience({ message: WEB, workspaceId: 'w1', postId: 'p1', label: en.posts.details.tiktokAudienceAction })
    const [message, opts] = toastError.mock.calls[0]
    expect(message).toBe('Choose who can see this TikTok video first')
    expect(opts.action.label).toBe('Choose audience')
    opts.action.onClick()
    expect(assign).toHaveBeenCalledWith('/workspace/w1/compose?postId=p1&focus=settings')
  })

  it('shows the toast without an action when the workspace is not known', () => {
    offerTikTokAudience({ message: WEB, workspaceId: null, postId: 'p1', label: 'Choose audience' })
    expect(toastError.mock.calls[0][1]).not.toHaveProperty('action')
  })

  it('is worded in both locales', () => {
    expect(es.posts.details.tiktokAudience).toBeTruthy()
    expect(es.posts.details.tiktokAudienceAction).toBeTruthy()
    expect(es.posts.details.tiktokAudience).not.toBe(WEB)
  })
})
