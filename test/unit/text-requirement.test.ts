import { readFileSync } from 'fs'
import { join } from 'path'
import rules from '@/lib/platforms/common/platform-rules.json'
import { isTextRequired, publishTypeFor } from '@/lib/platforms/common/media-specs'
import { checkTextForPublish } from '@/lib/posts/post-readiness'
import { accountsMissingRequiredText } from '@/lib/posts/text-requirement'

/**
 * TikTok publishes a video with no caption.
 *
 * Its Content Posting API marks `post_info.title` optional ("If not specified,
 * the post will not have any captions"). Every Antwork surface required text
 * anyway, and on 2026-09-17 a new user with a video attached and an audience
 * chosen sat in front of a disabled Publish button whose last requirement was a
 * caption TikTok never asked for. They deleted their account.
 */

describe('isTextRequired', () => {
  it('lets TikTok go out without a caption', () => {
    expect(isTextRequired('tiktok')).toBe(false)
    expect(isTextRequired('TikTok')).toBe(false)
  })

  it.each(['x', 'linkedin', 'facebook', 'threads', 'instagram', 'youtube', 'pinterest'])(
    'still requires text on %s',
    (platform) => {
      expect(isTextRequired(platform)).toBe(true)
    }
  )

  it('requires text on a platform it does not know', () => {
    expect(isTextRequired('myspace')).toBe(true)
  })

  it('only lists platforms that exist', () => {
    for (const platform of rules.captionOptional) {
      expect(Object.keys(rules.platforms)).toContain(platform)
    }
  })
})

describe('accountsMissingRequiredText', () => {
  const accounts = [
    { id: 'tt', platform: 'tiktok' },
    { id: 'li', platform: 'linkedin' },
    { id: 'x', platform: 'x' },
  ]

  it('passes an empty TikTok-only post', () => {
    expect(
      accountsMissingRequiredText({ selectedAccountIds: ['tt'], accounts, sharedText: '  ' })
    ).toEqual([])
  })

  it('names the accounts that need text, and only those', () => {
    expect(
      accountsMissingRequiredText({ selectedAccountIds: ['tt', 'li'], accounts, sharedText: '' })
    ).toEqual(['li'])
  })

  it('judges a tailored account on its own copy', () => {
    expect(
      accountsMissingRequiredText({
        selectedAccountIds: ['li', 'x'],
        accounts,
        sharedText: '',
        forkedTexts: { x: 'short version' },
      })
    ).toEqual(['li'])
  })

  it('does not let a tailored empty copy hide behind a shared body', () => {
    expect(
      accountsMissingRequiredText({
        selectedAccountIds: ['li'],
        accounts,
        sharedText: 'shared',
        forkedTexts: { li: '   ' },
      })
    ).toEqual(['li'])
  })

  it('treats an account it cannot find as needing text', () => {
    expect(
      accountsMissingRequiredText({ selectedAccountIds: ['gone'], accounts, sharedText: '' })
    ).toEqual(['gone'])
  })
})

/**
 * Every gate that refuses empty text reads the same rule. There were six of
 * them, each hardcoding "every platform", which is how one rule could be wrong
 * in six places at once. Source-text, because reaching the real gates needs
 * Firestore and a Cloud Task.
 */
describe('the empty-text gates consult isTextRequired', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it.each([
    'src/lib/posts/create-posts.ts',
    'src/app/api/posts/publish/[platform]/route.ts',
    'src/lib/posts/text-requirement.ts',
  ])('%s', (path) => {
    expect(read(path)).toContain('isTextRequired(')
  })

  it("the validation bar has no rule of its own: it shows the send verdict's text_required", () => {
    const bar = read('src/components/workspace/compose/validation-bar.tsx')
    expect(bar).not.toContain('isTextRequired(')
    expect(bar).toContain('send.textRequired')
  })

  it('the compose page checks per account, not the shared body alone', () => {
    const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')
    expect(page).toContain('accountsMissingRequiredText(')
    expect(page).not.toMatch(/if \(!content\.trim\(\)\) \{\s*toast\.error\(tToasts\('postTextRequired'\)\)/)
  })

  it('the TikTok publisher omits an empty title instead of sending ""', () => {
    expect(read('src/lib/platforms/tiktok/publisher.ts')).toContain('...(postText ? { title: postText } : {})')
  })
})

/**
 * A story shows no text. Instagram's `STORIES` container has no caption and
 * Facebook's story endpoints take none, yet every surface refused an empty
 * story as `text_required` (found 2026-11-06).
 */
describe('stories need no text', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

  it('Instagram and Facebook stories go out without text', () => {
    expect(isTextRequired('instagram', { publishType: 'story' })).toBe(false)
    expect(isTextRequired('facebook', { publishType: 'story' })).toBe(false)
  })

  it('feed posts and reels still need text', () => {
    expect(isTextRequired('instagram', { publishType: 'timeline' })).toBe(true)
    expect(isTextRequired('instagram', {})).toBe(true)
    expect(isTextRequired('facebook', { publishType: 'timeline' })).toBe(true)
  })

  it('"story" means nothing on a platform without stories', () => {
    expect(isTextRequired('linkedin', { publishType: 'story' })).toBe(true)
  })

  it('reads the setting from platformMetadata by account id or create reference', () => {
    const meta = { acc1: { publishType: 'story' }, acc2: { publishType: 'timeline' } }
    expect(publishTypeFor(meta, 'acc1')).toBe('story')
    expect(publishTypeFor(meta, undefined, 'acc2')).toBe('timeline')
    expect(publishTypeFor(meta, 'missing')).toBeUndefined()
    expect(publishTypeFor(null, 'acc1')).toBeUndefined()
  })

  it('the dispatch check lets an empty story through and still refuses an empty feed post', () => {
    expect(checkTextForPublish('instagram', '', { publishType: 'story' })).toBeNull()
    expect(checkTextForPublish('instagram', '  ')).toMatchObject({ error: 'text_required' })
  })

  it('compose judges each account by its own story setting', () => {
    const accounts = [
      { id: 'ig', platform: 'instagram' },
      { id: 'fb', platform: 'facebook' },
    ]
    expect(
      accountsMissingRequiredText({
        selectedAccountIds: ['ig', 'fb'],
        accounts,
        sharedText: '',
        publishTypes: { ig: { publishType: 'story' } },
      })
    ).toEqual(['fb'])
  })

  it('the Instagram publisher sends no caption on a story', () => {
    expect(read('src/lib/platforms/instagram/publisher.ts')).toContain("if (postText && publishType !== 'story')")
  })

  it('every dispatch path passes the post\'s publish type', () => {
    expect(read('src/app/api/posts/publish/[platform]/route.ts')).toContain('isTextRequired(platform, { publishType, hasMedia:')
    expect(read('src/lib/posts/create-posts.ts')).toContain('publishTypeFor(metadataFor(target)')
    expect(read('src/lib/api-v1/post-result.ts')).toContain('{ publishType: own.publishType, hasMedia:')
    expect(read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')).toContain('publishTypes: instagramFacebookPostConfigs')
  })
})
