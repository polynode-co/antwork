/**
 * The silent save after a media change carried the OLD media list.
 *
 * `handleDraftUpdate` sets the pushed media into state and then saves in the
 * same call, but built the save from `draftPostForCanvas`, the memo of the
 * render before that setState. Removing or adding a file saved the list from
 * before the change; only the next save (the next keystroke) corrected it.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { mediaForCanvasPush } from '@/components/workspace/compose/draft-payload'

const OLD = ['https://storage.example/a.png', 'https://storage.example/b.png']

describe('mediaForCanvasPush', () => {
  it('saves the list the push names, not the one rendered before it', () => {
    expect(mediaForCanvasPush({ content: { mediaUrls: ['https://storage.example/a.png'] } }, OLD))
      .toEqual(['https://storage.example/a.png'])
  })

  it('saves no media when the push removed the last file', () => {
    expect(mediaForCanvasPush({ content: { mediaUrls: [] } }, OLD)).toEqual([])
  })

  it('keeps the rendered list when the push did not touch media', () => {
    expect(mediaForCanvasPush({ content: {} }, OLD)).toEqual(OLD)
    expect(mediaForCanvasPush({}, OLD)).toEqual(OLD)
  })
})

describe('compose page silent save', () => {
  const page = readFileSync(
    join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'),
    'utf8',
  )
  const start = page.indexOf('const handleDraftUpdate = React.useCallback(')
  const body = page.slice(start, page.indexOf('\n  }, [', start))

  it('builds the save from the update it was handed', () => {
    expect(start).toBeGreaterThan(-1)
    expect(body).toMatch(/mediaForCanvasPush\(updates,/)
    expect(body).not.toMatch(/const currentMediaUrls = draftPostForCanvas\?\.content\?\.mediaUrls/)
  })
})
