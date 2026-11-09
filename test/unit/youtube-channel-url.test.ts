/**
 * `youtubeChannelUrl`: which channel a YouTube account is, so the user can
 * tell a brand channel from the personal one (picking the personal one at
 * connect sends uploads to the wrong channel).
 */
import { youtubeChannelUrl } from '@/lib/platforms/display-handle'

const CHANNEL_ID = 'UC' + 'x1_-'.repeat(5) + 'ab'

describe('youtubeChannelUrl', () => {
  it('links the @handle when the account has one', () => {
    expect(youtubeChannelUrl({ platform: 'youtube', accountHandle: '@brandchan', accountId: CHANNEL_ID })).toBe(
      'https://www.youtube.com/@brandchan',
    )
  })

  it('falls back to the channel id for an account stored before its handle', () => {
    expect(youtubeChannelUrl({ platform: 'youtube', accountHandle: CHANNEL_ID, accountId: CHANNEL_ID })).toBe(
      `https://www.youtube.com/channel/${CHANNEL_ID}`,
    )
    expect(youtubeChannelUrl({ platform: 'youtube', accountHandle: CHANNEL_ID })).toBe(
      `https://www.youtube.com/channel/${CHANNEL_ID}`,
    )
  })

  it('is null for any other platform, or with nothing to link', () => {
    expect(youtubeChannelUrl({ platform: 'x', accountHandle: '@someone' })).toBeNull()
    expect(youtubeChannelUrl({ platform: 'youtube' })).toBeNull()
  })
})
