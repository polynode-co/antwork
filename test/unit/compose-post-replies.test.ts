import { readFileSync } from 'fs'
import { join } from 'path'
import { accountsWithReplies } from '@/lib/compose/post-replies'
import type { SocialAccount } from '@/types/database'

/**
 * #2992: the first comment and an X thread's replies live under the post, in
 * the composer's main column, and only there. In the Options tab (which opens
 * on Preview) a post saying "links in the first reply" looked as if it had none.
 */

const account = (id: string, platform: string) => ({ id, platform, accountName: id }) as unknown as SocialAccount

describe('accountsWithReplies', () => {
  it('keeps every platform with a first comment or a thread, in order', () => {
    const accounts = ['x', 'linkedin', 'tiktok', 'youtube', 'threads', 'bluesky', 'mastodon', 'instagram', 'facebook', 'pinterest']
      .map(p => account(p, p))
    expect(accountsWithReplies(accounts).map(a => a.platform)).toEqual(
      ['x', 'linkedin', 'youtube', 'threads', 'bluesky', 'mastodon', 'instagram', 'facebook'],
    )
  })

  it('leaves out an Instagram or Facebook story, which takes no comments', () => {
    const accounts = [account('ig', 'instagram'), account('fb', 'facebook')]
    expect(accountsWithReplies(accounts, { ig: { publishType: 'story' }, fb: { publishType: 'timeline' } }).map(a => a.id)).toEqual(['fb'])
  })
})

describe('where they are edited', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
  const canvas = read('src/components/workspace/compose-canvas.tsx')
  const actions = read('src/components/workspace/compose/compose-actions.tsx')
  const sidebar = read('src/components/workspace/compose/compose-sidebar.tsx')

  it('in the main column, under the media, writing through the same callbacks', () => {
    const start = canvas.indexOf('<MediaCarousel')
    const replies = canvas.indexOf('<PostReplies', start)
    expect(replies).toBeGreaterThan(start)
    const block = canvas.slice(replies, canvas.indexOf('/>', replies))
    expect(block).toContain('onFirstCommentChange={onFirstCommentChange}')
    expect(block).toContain('onThreadPartsChange={onThreadPartsChange}')
  })

  it('not in the Options tab: one editor per field', () => {
    expect(actions).not.toMatch(/firstComment|threadParts|ThreadPartsEditor/)
    expect(sidebar).not.toContain('onFirstCommentChange')
    expect(sidebar).not.toContain('onThreadPartsChange')
  })

  it('the preview shows them under the post', () => {
    expect(sidebar).toContain('<PreviewReplies')
  })
})

describe('a first comment the publish would skip is not offered as if it would post', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('the server says where it posts, with the same gates the publisher uses', () => {
    const userAccess = read('src/lib/access/user-access.ts')
    expect(userAccess).toContain('...metaCommentReplyPlatformsFor(user.uid)')
    expect(userAccess).toContain("youtubeRepliesRequestedFor(user.uid) ? ['youtube']")
  })

  it('the composer shows the note instead of the box there', () => {
    const replies = read('src/components/workspace/compose/post-replies.tsx')
    // By account, not platform: a Unified Login Instagram account has its own key (#3283).
    expect(replies).toContain('available={access.firstCommentPlatforms.includes(firstCommentAccessKey(account))}')
    expect(replies).toContain('if (!open && !available) return notYet')
  })
})
