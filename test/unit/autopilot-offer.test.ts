import { isFirstPublish } from '@/lib/routines/autopilot-offer'

/** A fake admin Firestore: `posts` answers the published ids, `routines` N docs. */
function fakeDb(publishedIds: string[], routines: number) {
  const collection = (name: string) => {
    const query = {
      where: () => query,
      limit: () => query,
      get: async () =>
        name === 'posts'
          ? { docs: publishedIds.map((id) => ({ id })), empty: publishedIds.length === 0 }
          : { docs: Array.from({ length: routines }, () => ({})), empty: routines === 0 },
    }
    return query
  }
  return { collection } as unknown as Parameters<typeof isFirstPublish>[0]
}

describe('isFirstPublish (#2640: Autopilot offered after the first published post)', () => {
  it.each([
    [['p1'], 0, ['p1'], true],
    [['p1', 'p2'], 0, ['p1', 'p2'], true],
    [['old', 'p1'], 0, ['p1'], false],
    [['p1'], 1, ['p1'], false],
    [[], 0, [], false],
  ])('published %j, %i routines, just published %j → %s', async (published, routines, ids, expected) => {
    expect(await isFirstPublish(fakeDb(published, routines), 'ws1', ids)).toBe(expected)
  })
})
