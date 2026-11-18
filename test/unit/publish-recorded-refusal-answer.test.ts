/**
 * A post the publish route has finished with (marked failed, reason reported)
 * answers its Cloud Task 200. A non-2xx there counted as a failed task attempt
 * and made Cloud Tasks dispatch it again: posts refused by YouTube's daily
 * upload limit counted as task failures on top of publish failures. An attempt worth retrying keeps its non-2xx.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const source = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

const REASONS = ['no_text', 'no_account', 'account_paused', 'account_unpaid', 'account_disconnected', 'account_unhealthy', 'platform_hold']

describe('publish route: what a recorded refusal answers the task', () => {
  it('is 200', () => {
    expect(source).toMatch(/const RECORDED_REFUSAL = 200;/)
  })

  it.each(REASONS)('%s: marks the post failed, reports it, then answers the recorded refusal', (reason) => {
    const at = source.indexOf(`capturePublishFailure(post, platform, postId, '${reason}'`)
    expect(at).toBeGreaterThan(-1)
    const before = source.slice(at - 900, at)
    const after = source.slice(at, at + 500)
    expect(before).toMatch(/postRef\.update\(\{[\s\S]*status: 'failed'/)
    expect(after).toMatch(/\}, \{ status: RECORDED_REFUSAL \}\);/)
    expect(after.slice(0, after.indexOf('RECORDED_REFUSAL'))).not.toMatch(/\{ status: \d+ \}/)
  })

  it('a refusal by the platform that no retry can change answers it too', () => {
    expect(source).toMatch(/const answerStatus = isPermanent \? RECORDED_REFUSAL : statusCode;/)
    expect(source).toMatch(/status: 'failed', error: cleaned,\s*\}, \{ status: answerStatus \}\);/)
  })

  it('a transient failure still answers 500, so Cloud Tasks retries and the alert sees it', () => {
    expect(source).toMatch(/\} else \{[\s\S]{0,260}statusCode = 500;/)
  })

  it('an unauthenticated call and an unexpected crash are still errors', () => {
    expect(source).toMatch(/\{ status: 401 \}/)
    expect(source).toMatch(/error: 'Internal server error'[\s\S]{0,200}\{ status: 500 \}/)
  })
})
