/**
 * Saving a scheduled post with a version that fails its checks.
 *
 * `saveScheduledEdit` writes each version in turn and stops at the first
 * refusal. The send button counted only the valid versions ("Update 1 of 4")
 * while the save sent every one, so the press was refused part-way: versions
 * before the refused one were saved, the rest not, and one could keep its new
 * text without the media the others kept. The composer now refuses to start
 * such a save, and the button says why.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { blocksInPlaceSave } from '@/components/workspace/compose/scheduled-edit'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('blocksInPlaceSave', () => {
  it('blocks a save of several versions when any one fails', () => {
    expect(blocksInPlaceSave(['x1', 'ig1', 'tt1', 'li1'], { x1: true, ig1: false, tt1: false, li1: false })).toBe(true)
    expect(blocksInPlaceSave(['x1', 'ig1'], { x1: true, ig1: false })).toBe(true)
  })

  it('lets every version go when all pass or are not checked yet', () => {
    expect(blocksInPlaceSave(['x1', 'ig1'], { x1: true, ig1: true })).toBe(false)
    expect(blocksInPlaceSave(['x1', 'ig1'], {})).toBe(false)
  })

  it('ignores a failing account that is not part of the save', () => {
    expect(blocksInPlaceSave(['x1', 'li1'], { x1: true, li1: true, ig1: false })).toBe(false)
  })

  it('leaves a single version to the server, whose refusal says what is wrong', () => {
    expect(blocksInPlaceSave(['ig1'], { ig1: false })).toBe(false)
  })
})

describe('the composer wiring', () => {
  const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')
  const canvas = read('src/components/workspace/compose-canvas.tsx')

  it('refuses an in-place save before any request, except a draft send', () => {
    const handler = page.slice(page.indexOf('const handleUpdateScheduled = useCallback'))
    const guard = handler.indexOf('!sendDraft && blocksInPlaceSave(selectedPlatforms, platformValidationsRef.current)')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(handler.indexOf('saveScheduledEdit({'))
    expect(guard).toBeLessThan(handler.indexOf('uploadMediaFiles('))
  })

  it('hears each version\'s verdict from the canvas and marks the scheduled set', () => {
    expect(page).toContain('onPlatformValidationsChange={handlePlatformValidationsChange}')
    expect(page).toMatch(/savesVersionsTogether=\{[^}]*editsScheduledSet/)
    expect(canvas).toContain('onPlatformValidationsChangeRef.current?.(platformValidations)')
  })

  it('blocks the send button, the phone bar and every send path with the reason', () => {
    expect(canvas).toContain('savesVersionsTogether && blocksInPlaceSave(editPlatforms, platformValidations)')
    expect(canvas).toContain('const sendBlockedReason = publisherSendBlock ?? versionsBlockReason')
    expect(canvas).toContain('sendBlockedReasonRef.current = sendBlockedReason')
  })

  it('says why in both languages', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      expect(typeof messages.compose.actions.disabledReasons.everyVersionValid).toBe('string')
    }
  })
})
