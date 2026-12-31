/**
 * The composer opens a post from the workspace list, which is read once and
 * not kept live. A post scheduled since still reads as a draft there, and the
 * silent draft save that followed a media add was refused with
 * `post_not_draft`. The opened post's status is read again, and silent saves
 * go only to what the database still holds as a draft.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { draftSavableTargets, readPostStatuses } from '@/lib/compose/loaded-post'

describe('draftSavableTargets', () => {
  const targets = [{ postId: 'a' }, { postId: 'b' }, { postId: 'c' }, { postId: 'd' }]

  it('keeps only posts the database holds as a draft or a failed post', () => {
    const statuses = new Map<string, string | null>([
      ['a', 'scheduled'],
      ['b', 'draft'],
      ['c', 'failed'],
      ['d', 'pending_approval'],
    ])
    expect(draftSavableTargets(targets, statuses).map(t => t.postId)).toEqual(['b', 'c'])
  })

  it('drops a post that is gone', () => {
    expect(draftSavableTargets([{ postId: 'a' }], new Map([['a', null]]))).toEqual([])
  })

  it("keeps a post it has no answer for: the composer's own verdict stands", () => {
    expect(draftSavableTargets(targets, new Map())).toEqual(targets)
  })
})

describe('readPostStatuses', () => {
  it('reads each post once and records its stored status', async () => {
    const read = jest.fn(async (id: string) => (id === 'gone' ? null : { status: id === 's' ? 'scheduled' : 'draft' }))
    const statuses = await readPostStatuses(['s', 'd', 's', 'gone'], read)
    expect(read).toHaveBeenCalledTimes(3)
    expect(Array.from(statuses)).toEqual(expect.arrayContaining([['s', 'scheduled'], ['d', 'draft'], ['gone', null]]))
  })

  it('reads a soft-deleted post as gone', async () => {
    const statuses = await readPostStatuses(['x'], async () => ({ status: 'draft', deletedAt: new Date() }))
    expect(statuses.get('x')).toBeNull()
  })

  it('leaves out a post whose read failed', async () => {
    const statuses = await readPostStatuses(['ok', 'err'], async (id) => {
      if (id === 'err') throw new Error('offline')
      return { status: 'draft' }
    })
    expect(statuses.has('err')).toBe(false)
    expect(statuses.get('ok')).toBe('draft')
  })
})

describe('compose page', () => {
  const page = readFileSync(join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'), 'utf8')

  it('reads an opened post again before a silent save', () => {
    expect(page).toContain('readPostStatuses(listed.map(post => post.id), readStoredPost)')
    const autosave = page.slice(page.indexOf('const autosaveExisting = useCallback'), page.indexOf('draftSaver.save({'))
    expect(autosave).toContain('const statuses = await statusCheck')
    expect(autosave).toContain('draftSavableTargets(live, statuses)')
    // A post that read says is out is named, not silently skipped (#519).
    expect(autosave).toContain('tellAlreadyPublished(published.postId)')
  })
})
