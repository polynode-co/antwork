import { readFileSync } from 'fs'
import { join } from 'path'

/**
 * "Failed to save draft" says why (2026-11-17).
 *
 * A save of a post with a version per network went through routes that answer
 * a refusal with its reason (`{error, code}`: `invalid_thread`, "a link may
 * appear in only one post of a thread"), but the composer built its error from
 * the status alone, so the toast said "Failed to save draft" and nothing else.
 *
 * Source-text, like `compose-tailoring-reachable.test.ts`: there is no React
 * test environment here.
 */

const PAGE = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'), 'utf8')

describe('a refused draft save shows its reason', () => {
  it('reads the route answer instead of building an error from the status', () => {
    expect(PAGE).not.toMatch(/throw new ApiResponseError\('Failed to (update campaign post|add campaign targets|drop campaign target|save drafts)', response\.status\)/)
    expect(PAGE.match(/throw await apiResponseError\(response, 'Failed to /g)?.length).toBeGreaterThanOrEqual(4)
  })

  it('names an already published post on silent and clicked saves alike (#519)', () => {
    expect(PAGE).toContain('onAlreadyPublished: (req) => alreadyPublishedRef.current(')
    // Send, Save draft and save-before-switching.
    expect(PAGE.match(/code === POST_ALREADY_PUBLISHED\)/g)).toHaveLength(3)
    expect(PAGE.match(/tellAlreadyPublished\(draftId\)/g)).toHaveLength(3)
  })

  it('puts the reason under every "Failed to save draft" toast', () => {
    const toasts = PAGE.match(/toast\.error\(tToasts\('failedToSaveDraft'\)[^\n]*/g) ?? []
    expect(toasts.length).toBeGreaterThan(0)
    for (const line of toasts) expect(line).toContain('description: saveRefusalReason(error)')
  })
})
