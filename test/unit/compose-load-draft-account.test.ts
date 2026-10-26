import fs from 'fs'
import path from 'path'
import { selectionForLoadedPost } from '@/components/workspace/compose/loaded-selection'

/**
 * 2026-10-22: a draft opened at `/compose?postId=` showed no account ("Pick
 * where this post goes") while its document had one. The post loaded from the
 * workspace list before the account list arrived, the composer snapshotted
 * that empty selection, then the API fallback loaded the post again and the
 * snapshot, newer than the post, won as "unsaved edits". Every later visit
 * rewrote the snapshot, so the draft never showed its account again.
 */

const page = fs.readFileSync(
  path.join(__dirname, '../..', 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'),
  'utf8',
)

describe('selectionForLoadedPost', () => {
  it('keeps a snapshot selection the user made', () => {
    expect(selectionForLoadedPost(['acc-x'], ['acc-fb'])).toEqual(['acc-x'])
    expect(selectionForLoadedPost(['acc-x', 'acc-li'], ['acc-x'])).toEqual(['acc-x', 'acc-li'])
  })

  it("falls back to the post's account when the snapshot's selection is empty", () => {
    // The poisoned snapshot from the loading gap.
    expect(selectionForLoadedPost([], ['acc-fb'])).toEqual(['acc-fb'])
  })

  it("falls back to the post's accounts when the snapshot has none", () => {
    expect(selectionForLoadedPost(undefined, ['acc-fb'])).toEqual(['acc-fb'])
    expect(selectionForLoadedPost(null, ['acc-x', 'acc-li'])).toEqual(['acc-x', 'acc-li'])
  })

  it('is empty only when neither has an account', () => {
    expect(selectionForLoadedPost([], [])).toEqual([])
  })

  it('returns a copy, never the input array', () => {
    const snapshot = ['acc-x']
    expect(selectionForLoadedPost(snapshot, [])).not.toBe(snapshot)
  })
})

describe('compose page load path', () => {
  const loadPostBody = page.slice(
    page.indexOf('const loadPost = (post: ScheduledPost) => {'),
    page.indexOf('if (!postToLoad) {'),
  )

  it('loads a ?postId= post once, whichever of the list and the API answers first', () => {
    // The guard sits inside loadPost, so the API fallback's late answer is
    // dropped too, not only the effect's re-runs.
    expect(loadPostBody).toMatch(/if \(loadedPostIdRef\.current === postIdFromUrl\) return\s+loadedPostIdRef\.current = postIdFromUrl/)
  })

  it('selects the accounts through one path in both load branches', () => {
    const perform = page.slice(
      page.indexOf('const performLoadDraft = useCallback('),
      page.indexOf('// Helper function to upload media files'),
    )
    expect(perform).not.toMatch(/setSelectedPlatforms\(/)
    expect(perform.match(/selectLoadedAccounts\(/g)?.length).toBe(2)
    expect(perform).toMatch(/selectLoadedAccounts\(selectionForLoadedPost\(\s*persistedState\.selectedPlatforms/)
  })

  it('writes no snapshot while a loaded post waits for its accounts', () => {
    const autosave = page.slice(
      page.indexOf('// Debounce the save'),
      page.indexOf('savePersistedState({', page.indexOf('// Debounce the save')),
    )
    expect(autosave).toMatch(/if \(pendingRawPlatformsRef\.current\) return/)
  })
})
