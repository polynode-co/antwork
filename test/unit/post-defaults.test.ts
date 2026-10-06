/**
 * What an account remembers from its last published post. The read side is
 * `agent-service/app/mcp/post_defaults.py`; a parity test there pins the keys.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn() }))

import { pickPostDefaults, STICKY_POST_SETTINGS } from '@/lib/platforms/post-defaults'

describe('pickPostDefaults', () => {
  it('keeps only the sticky keys of a YouTube post', () => {
    expect(
      pickPostDefaults('youtube', {
        privacyStatus: 'unlisted',
        categoryId: '28',
        madeForKids: false,
        title: 'A title is about this video, not the channel',
      }),
    ).toEqual({ privacyStatus: 'unlisted', categoryId: '28', madeForKids: false })
  })

  it('remembers the Pinterest board', () => {
    expect(pickPostDefaults('pinterest', { boardId: 'b1', pinTitle: 'x' })).toEqual({ boardId: 'b1' })
  })

  it('never remembers TikTok settings', () => {
    // TikTok's guidelines: audience chosen per post, nothing preselected.
    expect(STICKY_POST_SETTINGS.tiktok).toBeUndefined()
    expect(pickPostDefaults('tiktok', { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComments: true })).toBeNull()
  })

  it('returns null when nothing sticky was set', () => {
    expect(pickPostDefaults('youtube', { title: 'x', categoryId: '' })).toBeNull()
    expect(pickPostDefaults('youtube', undefined)).toBeNull()
  })
})
