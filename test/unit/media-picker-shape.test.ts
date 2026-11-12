import { readFileSync } from 'fs'
import { join } from 'path'
import en from '@/messages/en.json'
import { filterAndSortMedia } from '@/components/media/media-toolbar'

const MODAL = readFileSync(
  join(process.cwd(), 'src/components/posts/dialogs/upload-media-modal.tsx'),
  'utf8'
)
const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/media/page.tsx'),
  'utf8'
)

describe('the picker and the library page are one surface', () => {
  it('both read the library through the same hook', () => {
    // The fetch is not a simple GET: the media collection under-reports usage,
    // because a file can be attached to a post without ever having been
    // uploaded. Two copies means one of them eventually stops counting.
    expect(MODAL).toContain('useMediaLibrary(')
    expect(PAGE).toContain('useMediaLibrary(')
    expect(MODAL).not.toContain('/api/workspace/${workspaceId}/media')
  })

  it('both render the same card and the same toolbar', () => {
    for (const source of [MODAL, PAGE]) {
      expect(source).toContain('<MediaCard')
      expect(source).toContain('<MediaToolbar')
      expect(source).toContain('filterAndSortMedia')
    }
  })

  it('the picker drops the page-only "unused" tab', () => {
    // You are choosing what to attach, not auditing what nothing uses.
    expect(MODAL).toContain("const TYPE_TABS: MediaTypeTab[] = ['all', 'image', 'video', 'document']")
  })
})

describe('the library page (Media v3)', () => {
  it('has two views, Grid and List, not three densities', () => {
    expect(PAGE).toContain("type MediaView = 'grid' | 'list'")
    expect(PAGE).toContain('<MediaTable')
    expect(PAGE).not.toContain('density')
    expect(en.media).not.toHaveProperty('density')
  })

  it('never deletes a file a post uses, and says so before the click', () => {
    expect(PAGE).toContain('files.filter((file) => file.usedInPosts === 0)')
    expect(PAGE).toContain("tSelection('blockedNote'")
  })

  it('shows the owner storage against the plan allowance', () => {
    expect(PAGE).toContain('?storage=1')
    expect(PAGE).toContain('<StorageMeter')
  })

  it('uses the shared flat button', () => {
    expect(PAGE).toContain("flatButtonClass('primary'")
    expect(PAGE).not.toContain('RaisedButton')
  })
})

describe('the two halves of the picker are one view', () => {
  it('has no tabs splitting upload from library', () => {
    // `handleConfirm` has always submitted both together; the tabs made them
    // look exclusive.
    expect(MODAL).not.toContain('TabsTrigger')
    expect(en.mediaSelection).not.toHaveProperty('tabs')
  })

  it('hands out a fresh object URL rather than the one it previews', () => {
    // The modal revokes its own previews on close and compose-canvas revokes
    // what it is handed. One URL with two owners breaks whichever renders last.
    expect(MODAL).toContain('preview: URL.createObjectURL(file)')
  })
})

describe('filterAndSortMedia', () => {
  const at = (iso: string) => new Date(iso)
  const files = [
    { id: 'a', name: 'alpha.png', type: 'image', size: 300, uploadedAt: at('2026-01-03'), usedInPosts: 2 },
    { id: 'b', name: 'beta.mp4', type: 'video', size: 900, uploadedAt: at('2026-01-01'), usedInPosts: 0 },
    { id: 'c', name: 'gamma.pdf', type: 'document', size: 100, uploadedAt: at('2026-01-02'), usedInPosts: 0 },
  ]
  const run = (over: Partial<Parameters<typeof filterAndSortMedia>[1]> = {}) =>
    filterAndSortMedia(files, {
      query: '',
      tab: 'all',
      sort: 'newest',
      kindOf: (f) => f.type,
      ...over,
    })

  it('counts the searched set, not the whole library', () => {
    // A count that ignores the search contradicts the grid under it.
    expect(run().counts.all).toBe(3)
    expect(run({ query: 'a' }).counts.all).toBe(3)
    expect(run({ query: 'beta' }).counts).toMatchObject({ all: 1, video: 1, image: 0 })
  })

  it('counts unused separately from type', () => {
    expect(run().counts.unused).toBe(2)
  })

  it('sorts newest first by default and honours the other keys', () => {
    expect(run().visible.map((f) => f.id)).toEqual(['a', 'c', 'b'])
    expect(run({ sort: 'oldest' }).visible.map((f) => f.id)).toEqual(['b', 'c', 'a'])
    expect(run({ sort: 'largest' }).visible.map((f) => f.id)).toEqual(['b', 'a', 'c'])
    expect(run({ sort: 'name' }).visible.map((f) => f.id)).toEqual(['a', 'b', 'c'])
  })

  it('filters by tab after searching', () => {
    expect(run({ tab: 'video' }).visible.map((f) => f.id)).toEqual(['b'])
    expect(run({ tab: 'unused' }).visible.map((f) => f.id)).toEqual(['c', 'b'])
  })
})
