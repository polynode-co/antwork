import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * publish / schedule / unschedule on a live post must answer with a machine
 * code. `nextjs_client` only treats a coded 4xx as a refusal; the old prose
 * became "Failed to publish post <id>" plus an `$exception`, and ChatGPT
 * retried an edited, already-published post three times (prd, 2026-10-12).
 */
describe('already-published refusal', () => {
  // publish-post and schedule-post answer through `agentSendRefusal`, the
  // payloads they shared once their sequence moved to `publish-post.ts`.
  const FILES: Record<string, string> = {
    'publish-post': 'src/lib/posts/send-refusal-payload.ts',
    'schedule-post': 'src/lib/posts/send-refusal-payload.ts',
    'unschedule-post': 'src/app/api/internal/workspace/[workspaceId]/unschedule-post/route.ts',
  }
  it.each(Object.entries(FILES))('%s answers with a code', (route, file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8')
    expect(source).toContain("error: 'post_already_published'")
    expect(source).not.toContain("'Post is already published'")
    if (route !== 'unschedule-post') {
      const routeSource = readFileSync(join(process.cwd(), `src/app/api/internal/workspace/[workspaceId]/${route}/route.ts`), 'utf8')
      expect(routeSource).toContain('agentSendRefusal(')
    }
  })
})

/**
 * #2696 (Iker, 2026-11-11): the refusal says what to do instead. With the live
 * post in hand, publish_post and schedule_post answer as update_post does:
 * where to edit it on the platform (manualEdit, with its link) and, only if the
 * user wants it replaced, a new post.
 */
describe('already-published refusal says what to do instead', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { agentSendRefusal } = require('@/lib/posts/send-refusal-payload') as typeof import('@/lib/posts/send-refusal-payload')
  const live = {
    status: 'published',
    platform: 'instagram',
    platformStatus: { instagram: { postId: '178', publishedUrl: 'https://www.instagram.com/p/abc/' } },
  }

  it('names the platform edit and a new post, with the code', async () => {
    const res = await agentSendRefusal({ kind: 'published', post: live }, 'p1', 'This post is already published.')
    const body = (await res.json()) as Record<string, unknown>
    expect(res.status).toBe(409)
    expect(body.error).toBe('post_already_published')
    expect(body.postId).toBe('p1')
    expect(body.manualEdit).toEqual(expect.objectContaining({ where: expect.any(String), how: expect.any(String) }))
    expect(body.nextStep).toMatch(/manualEdit/)
    expect(body.nextStep).toMatch(/create a new post/)
  })

  it('keeps the plain message when the post is not at hand', async () => {
    const res = await agentSendRefusal({ kind: 'published' }, 'p1', 'This post is already published.')
    expect(await res.json()).toEqual({ error: 'post_already_published', message: 'This post is already published.' })
  })
})
