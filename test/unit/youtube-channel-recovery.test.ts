import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { YOUTUBE_CHANNEL_RECOVERY, YOUTUBE_CREATE_CHANNEL_URL } from '@/lib/socials/youtube-channel-recovery'

/**
 * YouTube finding no channel ends on a recovery panel, not a toast.
 *
 * The toast named the problem and neither way out: pick another Google account
 * (the connect always shows Google's chooser), or create a channel first.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe('YouTube no-channel recovery', () => {
  const tab = read('src/components/workspace/socials-tab.tsx')
  const callback = read('src/app/api/socials/youtube/callback/route.ts')
  const connect = read('src/app/api/socials/youtube/connect/route.ts')
  const panel = read('src/components/socials/youtube-channel-recovery.tsx')

  it('answers no_channel_found with the panel', () => {
    expect(tab).toMatch(/case 'no_channel_found':\s*setYoutubeNoChannel\(true\)/)
    expect(tab).toContain('<YouTubeChannelRecovery')
    expect(tab).toContain("handleConnect('youtube', { recovery: YOUTUBE_CHANNEL_RECOVERY })")
  })

  it('counts the failure as a product event, stamped with the panel', () => {
    const branch = callback.slice(callback.indexOf("code: 'no_channel_found'") - 200)
    expect(branch.slice(0, 400)).toContain('respondToConnectFailure({')
    expect(branch.slice(0, 400)).toContain('recoveryShown: YOUTUBE_CHANNEL_RECOVERY')
    const helper = read('src/lib/socials/provider-error.ts')
    expect(helper).toContain('recoveryShown: args.recoveryShown')
  })

  it('tags a retry from the panel, allowlisted', () => {
    expect(connect).toContain("searchParams.get('recovery') === YOUTUBE_CHANNEL_RECOVERY")
    expect(YOUTUBE_CHANNEL_RECOVERY).toBe('youtube_channel_guide')
  })

  it("retries through Google's account chooser", () => {
    // The retry is only useful for a wrong-account pick if Google asks again.
    expect(connect).toContain('prompt=consent+select_account')
  })

  it("links YouTube's create-channel page", () => {
    expect(YOUTUBE_CREATE_CHANNEL_URL).toBe('https://www.youtube.com/create_channel')
    expect(panel).toContain('href={YOUTUBE_CREATE_CHANNEL_URL}')
  })

  it('ships the copy in both locales', () => {
    for (const messages of [en, es]) {
      const r = messages.socials.youtubeRecovery
      for (const value of [
        r.title,
        r.body,
        r.otherAccount.title,
        r.otherAccount.body,
        r.noChannel.title,
        r.noChannel.body,
        r.noChannel.link,
        r.retry,
        r.dismiss,
      ]) {
        expect(typeof value).toBe('string')
        expect(value.length).toBeGreaterThan(0)
      }
    }
  })
})
