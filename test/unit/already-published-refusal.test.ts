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
