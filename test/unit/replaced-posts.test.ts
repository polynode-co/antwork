import { readFileSync } from 'fs'
import { join } from 'path'
import { replacementToOpen, type ReplacementPost } from '@/lib/posts/replaced-posts'

/**
 * #2988: a link to a draft the composer already sent (`?postId=<old>`) answered
 * a bare 404 "post not found". The draft is deleted on send and the new posts
 * name it in `replacesPostIds`; the route now says where it went and the
 * composer opens that instead.
 */

const post = (postId: string, status: string): ReplacementPost => ({ postId, status, platform: 'x', accountId: 'a' })

describe('replacementToOpen', () => {
  it('opens a version that can still be edited before a published one', () => {
    expect(replacementToOpen([post('p1', 'published'), post('p2', 'scheduled')])).toEqual({
      post: post('p2', 'scheduled'),
      editable: true,
    })
  })

  it('shows the published post when every version already went out', () => {
    expect(replacementToOpen([post('p1', 'published')])).toEqual({ post: post('p1', 'published'), editable: false })
  })

  it('has nothing to open without a replacement', () => {
    expect(replacementToOpen([])).toBeNull()
  })
})

describe('GET /api/posts/[postId] on a replaced draft', () => {
  const route = readFileSync(join(process.cwd(), 'src/app/api/posts/[postId]/route.ts'), 'utf8')
  const missing = route.slice(route.indexOf('if (!postDoc.exists || postData?.deletedAt)'))

  it('looks the replacement up only for someone with access to the workspace', () => {
    // It reveals post ids in that workspace.
    expect(missing.indexOf('roleIn(workspace, userId)')).toBeGreaterThan(-1)
    expect(missing.indexOf('roleIn(workspace, userId)')).toBeLessThan(missing.indexOf('postsReplacing('))
    expect(missing).toContain('canSee ? await postsReplacing(')
  })

  it("answers the same code MCP get_post does", () => {
    expect(missing).toContain("code: 'post_replaced', replacedBy")
  })
})
