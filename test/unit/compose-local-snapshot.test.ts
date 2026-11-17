import { readFileSync } from 'fs'
import { join } from 'path'
import { snapshotStandsInForPost, updatedAtMs } from '@/lib/compose/local-snapshot'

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
  const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'), 'utf8')

  it('decides with snapshotStandsInForPost', () => {
    expect(page).toContain('snapshotStandsInForPost(persistedState, draftPost.id, postUpdatedMs)')
    expect(page).not.toMatch(/persistedState\.timestamp\s*>/)
  })

  it('stores the base with every snapshot and moves it on its own saves', () => {
    expect(page).toContain('baseUpdatedAt: currentDraftId ? baseUpdatedAtRef.current : null')
    expect(page).toContain('if (results.some(result => result.ok)) baseUpdatedAtRef.current = Date.now()')
  })
})
