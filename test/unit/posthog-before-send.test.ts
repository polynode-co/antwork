import type { CaptureResult } from 'posthog-js'

import { createBeforeSend } from '@/lib/posthog-before-send'

/**
 * Guards the shared `before_send`.
 *
 * The hook filters unactionable exceptions and stamps `app_env`, `$release`,
 * and the automation tag on every event. It is passed to two `posthog.init`
 * calls — the normal provider and the `global-error.tsx` crash path. A
 * ChunkLoadError once skipped the crash init and opened a fresh issue four days
 * after the filter shipped, because the filter lived in only one init. These
 * tests hold the filter and the stamps in the one place both inits now use.
 */
const exception = (list: Array<{ type?: string; value?: string }>): CaptureResult =>
  ({
    event: '$exception',
    properties: { $exception_list: list },
  }) as unknown as CaptureResult

describe('createBeforeSend', () => {
  const beforeSend = createBeforeSend('prd')

  it('drops the client ChunkLoadError by type', () => {
    expect(beforeSend(exception([{ type: 'ChunkLoadError' }]))).toBeNull()
  })

  it('drops the opaque cross-origin "Script error."', () => {
    expect(beforeSend(exception([{ value: 'Script error.' }]))).toBeNull()
  })

  it('drops the aborted-request rejection by value prefix', () => {
    const value = 'AbortError: The user aborted a request.'
    expect(beforeSend(exception([{ type: 'DOMException', value }]))).toBeNull()
  })

  it('keeps a real exception and stamps env, release, and automation', () => {
    process.env.NEXT_PUBLIC_COMMIT_SHA = 'abc123'
    const result = beforeSend(exception([{ type: 'TypeError', value: 'x is undefined' }]))
    expect(result).not.toBeNull()
    expect(result?.properties).toMatchObject({
      app_env: 'prd',
      $release: 'abc123',
      is_automated: false,
      automation_reason: null,
    })
  })

  it('stamps non-exception events too', () => {
    const pageview = { event: '$pageview', properties: {} } as unknown as CaptureResult
    expect(beforeSend(pageview)?.properties).toMatchObject({ app_env: 'prd' })
  })
})
