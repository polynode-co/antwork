import { readFileSync } from 'fs'
import { join } from 'path'
import { parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

/**
 * 2026-10-18: connecting a second YouTube channel from another Google identity
 * deactivated the channel already connected, because the picker deactivated
 * every channel not in the current selection and Google lists only the signed-in
 * identity's channel. The later 401 was `youtubeSignupRequired`, which the
 * parser read as a generic auth error.
 */
describe('youtube select keeps channels it did not offer', () => {
  const route = read('src/app/api/socials/youtube/select/route.ts')

  it('deactivates only channels from this session that were unticked', () => {
    expect(route).toContain('const sessionAccountIds = new Set(accounts.map(')
    expect(route).toMatch(/if \(sessionAccountIds\.has\(accountData\.accountId\) && !selectedAccountIds\.includes\(accountData\.accountId\)\)/)
  })
})

/**
 * Connecting a second channel can hand back the first one again (Google signed
 * in to the same identity), and posts then go to the wrong channel. A fresh
 * connect that picked only channels already live closes
 * its attempt with `same_channel_again`, which connectAttempts tells the AI.
 */
describe('youtube select says when it granted the same channel again', () => {
  const route = read('src/app/api/socials/youtube/select/route.ts')

  it('flags a fresh connect whose every pick was already live here', () => {
    expect(route).toMatch(/!sessionData\.reauthAccountId &&\s+selectedAccounts\.length > 0 &&\s+selectedAccounts\.every\(\(acc: \{ id: string \}\) => liveChannelIds\.has\(acc\.id\)\)/)
    expect(route).toContain("connectedNote: 'same_channel_again' as const")
  })
})

describe('youtubeSignupRequired', () => {
  const error = new Error('YouTube API error (401): {"error":{"code":401,"errors":[{"reason":"youtubeSignupRequired"}]}}')

  it('tells the user to pick the Google account that owns the channel', () => {
    const parsed = parsePlatformError(error, 'youtube')
    expect(parsed.actionableAdvice).toContain('has no YouTube channel')
    expect(parsed.statusCode).toBe(401)
    expect(wasRecognised(parsed)).toBe(true)
  })
})
