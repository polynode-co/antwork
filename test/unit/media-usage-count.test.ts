/**
 * The Media page's "used / unused" must agree with the delete check, or the
 * page offers to delete a file the server then refuses as in use.
 *
 * - usage is matched on the storage path: a post keeps the library file under
 *   a different query string;
 * - the list route counts usage from the posts as stored now, so a file
 *   attached elsewhere (an AI tool, another tab) after the page read its post
 *   list reads as used;
 * - a refusal names the file and the posts that hold it.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { countMediaUsage, mediaUsageKey } from '@/lib/media/usage-key'
import { formatPostDate, postsUsingFrom } from '@/lib/media/delete-outcome'

let postDocs: Array<Record<string, unknown>> = []
let postsReadFails = false

jest.mock('@/lib/firebase-admin', () => {
  const adminDb = {
    collection: (name: string) => ({
      where: () => ({
        get: async () => {
          if (name !== 'posts') throw new Error(`unexpected collection ${name}`)
          if (postsReadFails) throw new Error('unavailable')
          return { docs: postDocs.map((data, i) => ({ id: `p${i}`, data: () => data })) }
        },
      }),
    }),
  }
  return { getAdminDb: () => adminDb, adminDb }
})

// Imported after the mock.
import { findPostsUsingMedia, withCurrentUsage } from '@/lib/media/library'

const LIBRARY_URL = 'https://firebasestorage.googleapis.com/v0/b/x/o/media%2Fws%2Fclip.mp4?alt=media'
const POST_URL = 'https://firebasestorage.googleapis.com/v0/b/x/o/media%2Fws%2Fclip.mp4?alt=media&token=abc'

beforeEach(() => {
  postDocs = []
  postsReadFails = false
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => jest.restoreAllMocks())

describe('mediaUsageKey / countMediaUsage', () => {
  it('matches a library URL and a post URL that differ only in their query string', () => {
    expect(mediaUsageKey(LIBRARY_URL)).toBe(mediaUsageKey(POST_URL))
  })

  it('counts posts, not occurrences, and skips posts without media', () => {
    const usage = countMediaUsage([
      { content: { mediaUrls: [POST_URL, LIBRARY_URL] } },
      { content: { mediaUrls: [POST_URL] } },
      { content: {} },
      { content: null },
    ])
    expect(usage.get(mediaUsageKey(LIBRARY_URL))).toBe(2)
  })
})

describe('withCurrentUsage (the web list route)', () => {
  it('counts a library file as used by a post that stores it with another query string', async () => {
    postDocs = [{ workspaceId: 'ws', content: { mediaUrls: [POST_URL] } }]
    const [item] = await withCurrentUsage('ws', [{ id: 'm1', url: LIBRARY_URL, usedInPosts: 0 }])
    expect(item.usedInPosts).toBe(1)
  })

  it('agrees with the delete check on the same posts', async () => {
    postDocs = [
      { workspaceId: 'ws', status: 'scheduled', content: { mediaUrls: [POST_URL] } },
      { workspaceId: 'ws', status: 'draft', content: { mediaUrls: ['https://other/file.png'] } },
    ]
    const [item] = await withCurrentUsage('ws', [{ id: 'm1', url: LIBRARY_URL }])
    const refusing = await findPostsUsingMedia('ws', LIBRARY_URL)
    expect(item.usedInPosts).toBe(refusing.length)
  })

  it('does not count a deleted post, and the delete check agrees', async () => {
    postDocs = [
      { workspaceId: 'ws', status: 'published', deletedAt: { seconds: 1 }, content: { mediaUrls: [POST_URL] } },
    ]
    const [item] = await withCurrentUsage('ws', [{ id: 'm1', url: LIBRARY_URL, usedInPosts: 1 }])
    expect(item.usedInPosts).toBe(0)
    await expect(findPostsUsingMedia('ws', LIBRARY_URL)).resolves.toEqual([])
  })

  it('still refuses a file a live post holds next to a deleted one', async () => {
    postDocs = [
      { workspaceId: 'ws', status: 'published', deletedAt: { seconds: 1 }, content: { mediaUrls: [POST_URL] } },
      { workspaceId: 'ws', status: 'draft', content: { mediaUrls: [POST_URL] } },
    ]
    const refusing = await findPostsUsingMedia('ws', LIBRARY_URL)
    expect(refusing.map((p) => p.id)).toEqual(['p1'])
    const [item] = await withCurrentUsage('ws', [{ id: 'm1', url: LIBRARY_URL }])
    expect(item.usedInPosts).toBe(1)
  })

  it('reads an unattached file as unused, whatever the stored count says', async () => {
    postDocs = [{ workspaceId: 'ws', content: { mediaUrls: [] } }]
    const [item] = await withCurrentUsage('ws', [{ id: 'm1', url: LIBRARY_URL, usedInPosts: 3 }])
    expect(item.usedInPosts).toBe(0)
  })

  it('keeps the stored counts when the posts cannot be read', async () => {
    postsReadFails = true
    const media = [{ id: 'm1', url: LIBRARY_URL, usedInPosts: 2 }]
    await expect(withCurrentUsage('ws', media)).resolves.toEqual(media)
  })
})

describe('a refused delete names its posts', () => {
  it('reads usedInPosts from the 409 body', async () => {
    const response = new Response(
      JSON.stringify({
        error: 'media_in_use',
        usedInPosts: [{ id: 'p1', status: 'scheduled', scheduledFor: '2030-01-02T10:00:00.000Z' }],
      }),
      { status: 409 }
    )
    await expect(postsUsingFrom(response)).resolves.toEqual([
      { id: 'p1', status: 'scheduled', scheduledFor: '2030-01-02T10:00:00.000Z' },
    ])
  })

  it('gives an empty list for an unreadable body', async () => {
    await expect(postsUsingFrom(new Response('not json', { status: 409 }))).resolves.toEqual([])
  })

  it('formats a date and leaves an unreadable one empty', () => {
    expect(formatPostDate('2030-01-02T10:00:00.000Z', 'en')).toMatch(/2030/)
    expect(formatPostDate('nope', 'en')).toBe('')
  })

  it('has the refusal lines in both locales', () => {
    for (const messages of [en, es]) {
      expect(messages.media.toasts).toHaveProperty('inUseFile')
      expect(messages.media.toasts).toHaveProperty('inUseFileUnnamed')
      expect(messages.media.toasts).toHaveProperty('inUsePost')
    }
  })
})

describe('the page and the hook', () => {
  const PAGE = readFileSync(
    join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/media/page.tsx'),
    'utf8'
  )
  const HOOK = readFileSync(join(process.cwd(), 'src/lib/media/use-media-library.ts'), 'utf8')
  const ROUTE = readFileSync(
    join(process.cwd(), 'src/app/api/workspace/[workspaceId]/media/route.ts'),
    'utf8'
  )

  it('the list route counts usage from the posts', () => {
    expect(ROUTE).toContain('withCurrentUsage(workspaceId, await listAllMedia(workspaceId))')
  })

  it('the hook matches on the storage path, never on the whole URL', () => {
    expect(HOOK).toContain('mediaUsageKey(file.url)')
    expect(HOOK).not.toContain('usage.get(file.url)')
  })

  it('the page keeps the posts from the refusal and marks the file used', () => {
    expect(PAGE).toContain('postsUsingFrom(response)')
    expect(PAGE).toContain("tToasts('inUseFile'")
    expect(PAGE).toContain('setLibraryFiles(')
  })
})
