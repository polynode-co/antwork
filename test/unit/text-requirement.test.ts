import { readFileSync } from 'fs'
import { join } from 'path'
import rules from '@/lib/platforms/common/platform-rules.json'
import { isTextRequired } from '@/lib/platforms/common/media-specs'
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
