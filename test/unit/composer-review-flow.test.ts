import { readFileSync } from 'fs'
import { join } from 'path'
import { failureAdviceOf } from '@/lib/posts/failure-advice'
import { UNRECOGNISED_ADVICE } from '@/lib/platforms/common/error-parser'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')
const canvas = read('src/components/workspace/compose-canvas.tsx')

/**
 * The composer opens posts an AI agent drafted, so the review path has to
 * work.
 */
describe('composer review flow', () => {
  it('opens a failed post editable instead of refusing it', () => {
    expect(page).toContain("const editable = post.status === 'draft' || post.status === 'scheduled' || post.status === 'failed'")
    expect(page).toMatch(/if \(editable\) \{\s*\n\s*\/\/|if \(editable\) \{/)
    expect(page).toContain("loadedPostStatus === 'failed' ? <FailedPostNotice advice={loadedFailure} helpHref={loadedFailureHelp} />")
  })

  it('reads a YouTube upload waiting for the daily reset as waiting, not failed (#3623)', () => {
    expect(page).toContain("setLoadedWaitingAt(loadedStatus === 'failed' ? waitingUntil(")
    expect(page).toContain("loadedPostStatus === 'failed' && loadedWaitingAt ? <WaitingPostNotice at={loadedWaitingAt} />")
    expect(page).toContain("loadedPostStatus === 'failed' && loadedWaitingAt ? tCompose('statusWaiting')")
    // The waiting notice comes first, so a waiting post never gets "Fix it here … post it now".
    expect(page.indexOf('<WaitingPostNotice')).toBeLessThan(page.indexOf('<FailedPostNotice'))
    for (const messages of [en, es]) {
      const editor = (messages as { compose: { editor: { statusWaiting: string; postNotice: Record<string, string> } } }).compose.editor
      expect(editor.statusWaiting).toBeTruthy()
      expect(editor.postNotice.waitingTitle).toBeTruthy()
      expect(editor.postNotice.waitingBody).toContain('{time}')
    }
  })

  it('opens a failed campaign target on its own', () => {
    expect(page).toContain("draftPost.status === 'failed' ? [] : campaignSiblings(draftPost, workspacePosts)")
  })

  it('stays on the post after saving it', () => {
    expect(page).toContain('if (savedDraftId || keepsCampaign) {')
  })

  it('shows a loading notice while a linked post is fetched', () => {
    expect(page).toContain('setIsLoadingPost(true)')
    expect(page).toContain('.finally(() => setIsLoadingPost(false))')
    expect(page).toContain('isLoadingPost ? <LoadingPostNotice />')
  })

  it('retries an upload interrupted by a hidden page once, by itself', () => {
    expect(canvas).toContain("if (hiddenDuringUpload && !options?.resumed) {")
    expect(canvas).toContain('await uploadAndAttachRef.current(failed, { resumed: true })')
  })

  it('ships both locales', () => {
    for (const messages of [en, es]) {
      const editor = (messages as { compose: { editor: Record<string, unknown> } }).compose.editor
      expect(editor.statusFailed).toBeTruthy()
      expect(editor.postNotice).toMatchObject({ loading: expect.any(String), failedTitle: expect.any(String), failedHint: expect.any(String) })
      expect(editor.media).toMatchObject({ keepScreenOpen: expect.any(String), uploadResuming: expect.any(String) })
    }
  })
})

describe('failureAdviceOf', () => {
  it('prefers the parsed advice', () => {
    expect(failureAdviceOf({
      platform: 'youtube',
      platformStatus: { youtube: { status: 'failed', errorMessage: 'YouTube API error (401)', actionableAdvice: 'Reconnect YouTube.' } },
    })).toBe('Reconnect YouTube.')
  })

  it('falls back to the message when the advice is the generic one', () => {
    expect(failureAdviceOf({
      platform: 'x',
      platformStatus: { x: { status: 'failed', errorMessage: 'X said no', actionableAdvice: UNRECOGNISED_ADVICE } },
    })).toBe('X said no')
  })

  it('falls back to the post message, then nothing', () => {
    expect(failureAdviceOf({ platform: 'x', errorMessage: 'Media missing' })).toBe('Media missing')
    expect(failureAdviceOf({ platform: 'x' })).toBeNull()
  })
})
