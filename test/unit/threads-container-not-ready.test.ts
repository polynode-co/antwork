import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, isThreadsContainerNotReady } from '@/lib/platforms'

/**
 * Threads refused a text-only post twice (prd, 2026-10-10 and 10-11) with code
 * 24 / subcode 4279009: the container did not exist yet. The same daily post
 * published fine on 10-12. Text posts used to be published with no wait at
 * all, and the failure read as "an issue with your media files" on a post
 * with none, and as permanent, so it was never retried. Body as thrown.
 */
const NOT_READY =
  'Threads publish error (400): {"error":{"message":"The requested resource does not exist","type":"OAuthException","code":24,"error_subcode":4279009,"is_transient":false,"error_user_title":"Media niet gevonden"}}'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

describe("Threads' container-not-ready refusal", () => {
  it('is recognised and never blamed on media files', () => {
    expect(isThreadsContainerNotReady(NOT_READY)).toBe(true)
    const parsed = parsePlatformError(new Error(NOT_READY), 'threads')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('media files')
    expect(parsed.actionableAdvice.toLowerCase()).toContain('retried')
  })

  it('is not treated as permanent, so the task retries it', () => {
    expect(read('src/app/api/posts/publish/[platform]/route.ts')).toContain(
      "!(platform === 'threads' && isThreadsContainerNotReady(publishError.message))"
    )
  })

  it('waits for the container and retries the publish once', () => {
    const publisher = read('src/lib/platforms/threads/publisher.ts')
    expect(publisher).toContain('await waitForThreadsContainer(creationId, account.accessToken, maxWaitMs)')
    expect(publisher).toContain('if (isThreadsContainerNotReady(firstError))')
    // The old fixed path published text with no wait.
    expect(publisher).not.toContain("Text posts don't need waiting")
  })

  it('only matches that subcode', () => {
    expect(isThreadsContainerNotReady('Threads publish error (400): {"error":{"code":100}}')).toBe(false)
  })
})
