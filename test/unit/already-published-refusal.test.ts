import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * publish / schedule / unschedule on a live post must answer with a machine
 * code. `nextjs_client` only treats a coded 4xx as a refusal; the old prose
 * became "Failed to publish post <id>" plus an `$exception`, and ChatGPT
 * retried an edited, already-published post three times (prd, 2026-10-12).
 */
describe('already-published refusal', () => {
  it.each(['publish-post', 'schedule-post', 'unschedule-post'])('%s answers with a code', (route) => {
    const source = readFileSync(
      join(process.cwd(), `src/app/api/internal/workspace/[workspaceId]/${route}/route.ts`),
      'utf8'
    )
    expect(source).toContain("error: 'post_already_published'")
    expect(source).not.toContain("'Post is already published'")
  })
})
