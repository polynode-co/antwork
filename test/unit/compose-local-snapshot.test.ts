import { readFileSync } from 'fs'
import { join } from 'path'
import {
  holdsUnsavedNewPost,
  latestUpdatedMs,
  reuseOpenAction,
  snapshotPostIds,
  snapshotRestorableAsNewPost,
  snapshotStandsInForPost,
  updatedAtMs,
} from '@/lib/compose/local-snapshot'

/**
 * #2990: a composer's local snapshot hid a video attached over MCP. The snapshot
 * re-stamps itself 500 ms after any state change (loading included), so "newer
 * than the saved post" said nothing about edits; it beat the saved post on every
 * open and the next autosave wrote the old media back over it.
 */

const T0 = Date.parse('2026-11-17T15:40:00Z') // loaded from this saved version
const T_MCP = Date.parse('2026-11-17T15:50:30Z') // the MCP attach

describe('snapshotStandsInForPost', () => {
  it('loses to a post written elsewhere after the snapshot was loaded (the bug)', () => {
    // The snapshot was re-stamped at 15:55, after the MCP change. Its base is
    // still the version it was loaded from.
    expect(snapshotStandsInForPost({ draftId: 'p1', baseUpdatedAt: T0 }, 'p1', T_MCP)).toBe(false)
  })

  it('keeps unsaved edits made on top of the version that is still saved', () => {
    expect(snapshotStandsInForPost({ draftId: 'p1', baseUpdatedAt: T0 }, 'p1', T0)).toBe(true)
  })

  it("keeps them after this composer's own save moved the base forward", () => {
    // Own autosave landed at ~T_MCP; the base was set to the time it returned.
    expect(snapshotStandsInForPost({ draftId: 'p1', baseUpdatedAt: T_MCP + 300 }, 'p1', T_MCP)).toBe(true)
  })

  it('never applies a snapshot of another post, or one written before the base existed', () => {
    expect(snapshotStandsInForPost({ draftId: 'p2', baseUpdatedAt: T0 }, 'p1', T0)).toBe(false)
    expect(snapshotStandsInForPost({ draftId: 'p1' }, 'p1', T0)).toBe(false)
    expect(snapshotStandsInForPost(null, 'p1', T0)).toBe(false)
  })

  it('stands in for any version of a multi-account post, whose save leaves draftId null', () => {
    const campaign = { draftId: null, postIds: ['p1', 'p2', 'p3'], baseUpdatedAt: T0 }
    expect(snapshotStandsInForPost(campaign, 'p2', T0)).toBe(true)
    expect(snapshotStandsInForPost(campaign, 'p9', T0)).toBe(false)
    expect(snapshotStandsInForPost(campaign, 'p2', T_MCP)).toBe(false)
  })
})

/**
 * 2026-11-20: New post opened with a copy of an edit. A multi-account post's
 * save leaves `draftId` null, so its snapshot looked like an unsaved new post;
 * New post restored its six accounts and Monday slot, one click from sending
 * those posts twice. A single scheduled post's unsaved edit did the same.
 */
describe('snapshotRestorableAsNewPost', () => {
  it('restores a new post that was never saved', () => {
    expect(snapshotRestorableAsNewPost({ draftId: null, postIds: [] })).toBe(true)
  })

  it('never restores a copy of an existing post or of a multi-account post', () => {
    expect(snapshotRestorableAsNewPost({ draftId: 'p1', postIds: ['p1'], baseUpdatedAt: T0 })).toBe(false)
    expect(snapshotRestorableAsNewPost({ draftId: null, postIds: ['p1', 'p2'], baseUpdatedAt: T0 })).toBe(false)
    expect(snapshotRestorableAsNewPost({ draftId: 'p1' })).toBe(false)
  })

  it('never restores a snapshot that cannot say what it was (written before postIds)', () => {
    expect(snapshotRestorableAsNewPost({ draftId: null, baseUpdatedAt: null })).toBe(false)
    expect(snapshotRestorableAsNewPost(null)).toBe(false)
  })
})

describe('reuseOpenAction (Duplicate)', () => {
  const blank = { content: '', mediaCount: 0, draftId: null, campaignEdit: null }

  it('loads the copy straight away over an empty composer', () => {
    expect(reuseOpenAction(blank)).toBe('load')
  })

  it('loads it over an edit of a saved post or multi-account post: nothing new to lose', () => {
    expect(reuseOpenAction({ ...blank, content: 'Black Friday', draftId: 'p1' })).toBe('load')
    expect(reuseOpenAction({ ...blank, content: 'Black Friday', campaignEdit: { postIdByAccount: { a: 'p1', b: 'p2' } } })).toBe('load')
  })

  it('asks, and never saves on its own, when a new post was never saved', () => {
    expect(reuseOpenAction({ ...blank, content: 'half a thought' })).toBe('ask')
    expect(reuseOpenAction({ ...blank, mediaCount: 1 })).toBe('ask')
    expect(holdsUnsavedNewPost({ ...blank, content: '   ' })).toBe(false)
  })
})

describe('snapshotPostIds', () => {
  it('is the open post and every version, once each', () => {
    expect(snapshotPostIds(null, [])).toEqual([])
    expect(snapshotPostIds('p1')).toEqual(['p1'])
    expect(snapshotPostIds(null, ['p1', 'p2'])).toEqual(['p1', 'p2'])
    expect(snapshotPostIds('p2', ['p1', 'p2', ''])).toEqual(['p2', 'p1'])
  })
})

describe('latestUpdatedMs', () => {
  it('is the newest readable version', () => {
    expect(latestUpdatedMs([new Date(T0), T_MCP, undefined])).toBe(T_MCP)
    expect(latestUpdatedMs([undefined])).toBeNaN()
  })
})

describe('updatedAtMs', () => {
  it('reads a Date, a Timestamp and a string', () => {
    expect(updatedAtMs(new Date(T0))).toBe(T0)
    expect(updatedAtMs({ toMillis: () => T0 })).toBe(T0)
    expect(updatedAtMs('2026-11-17T15:40:00Z')).toBe(T0)
    expect(updatedAtMs(undefined)).toBeNaN()
  })
})

describe('the composer uses the base, not the snapshot timestamp', () => {
  it('restores only a new post into New post, and records every version edited', () => {
    expect(page).toContain('return snapshotRestorableAsNewPost(snapshot) ? snapshot : null')
    expect(page).toContain('snapshotPostIds(draftId, campaignEdit ? Object.values(campaignEdit.postIdByAccount) : [])')
  })

  it('never saves behind the user on a Duplicate', () => {
    expect(page).not.toContain('handleSaveAndLoadDraftRef')
    expect(page).toContain("reuseOpenAction({ content, mediaCount: mediaFiles.length, draftId, campaignEdit }) === 'ask'")
  })

  it('stamps the snapshot only when its state changed', () => {
    expect(page).toContain('if (body === lastSnapshotBodyRef.current) return')
  })

  const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'), 'utf8')

  it('decides with snapshotStandsInForPost', () => {
    expect(page).toContain('snapshotStandsInForPost(persistedState, draftPost.id, postUpdatedMs)')
    expect(page).not.toMatch(/persistedState\.timestamp\s*>/)
  })

  it('stores the base with every snapshot and moves it on its own saves', () => {
    expect(page).toContain('baseUpdatedAt: identity.postIds.length > 0 ? baseUpdatedAtRef.current : null')
    expect(page).toContain('if (results.some(result => result.ok)) baseUpdatedAtRef.current = Date.now()')
  })
})
