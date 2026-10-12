/**
 * TikTok's pre-publish refresh judges the ACCESS token's age.
 *
 * TikTok's `expiresAt` is pinned to the one-year refresh token, so the old
 * "expires within an hour" check against it never fired, and the 24-hour
 * access token was only fresh because the nightly health check renewed it.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const PUBLISHER = readFileSync(join(process.cwd(), 'src/lib/platforms/tiktok/publisher.ts'), 'utf8')
const head = PUBLISHER.slice(
  PUBLISHER.indexOf('export async function publishToTikTok'),
  PUBLISHER.indexOf("console.log('Publishing to TikTok:'")
)

describe('TikTok pre-publish refresh', () => {
  it('keys off lastSyncAt, not the one-year expiresAt', () => {
    expect(head).toContain('account.lastSyncAt')
    expect(head).not.toContain('account.expiresAt')
    expect(head).toContain('TIKTOK_ACCESS_TOKEN_REFRESH_AFTER_MS')
  })

  it('renews before the 24-hour token can run out', () => {
    expect(PUBLISHER).toMatch(/TIKTOK_ACCESS_TOKEN_REFRESH_AFTER_MS = 20 \* 60 \* 60 \* 1000/)
  })
})
