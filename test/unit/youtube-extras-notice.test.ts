/**
 * A YouTube upload's `playlist` and `captions` are skipped by the publisher
 * unless the workspace owner is asked for `youtube.force-ssl` (#3460). The
 * draft, edit, schedule and publish answers say so first; nothing is refused.
 */
const workspaces: Record<string, Record<string, unknown>> = {
  ws1: { ownerId: 'owner-1' },
  review: { ownerId: 'owner-review' },
}
const reads: string[] = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => {
          reads.push(id)
          if (id === 'broken') throw new Error('unavailable')
          return { exists: id in workspaces, data: () => workspaces[id] }
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/socials/youtube-scopes', () => ({
  youtubeForceSslRequestedFor: (id: string | null | undefined) => id === 'owner-review',
}))

import {
  youtubeExtrasCheck,
  youtubeExtrasNote,
  youtubeExtrasNotice,
  youtubeExtrasSet,
} from '@/lib/platforms/youtube/extras-notice'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'
import type { PublishVerdict } from '@/lib/posts/publish-verdict'
import { readFileSync } from 'fs'
import { join } from 'path'

const captions = [{ language: 'en', srt: '1\n00:00:00,000 --> 00:00:02,000\nHi\n' }]
const both = { yt1: { playlist: 'Series', captions } }

beforeEach(() => {
  reads.length = 0
})

describe('youtubeExtrasNotice', () => {
  it('names the playlist and captions a channel without the permission will go out without', () => {
    const notice = youtubeExtrasNotice('youtube', both, 'yt1', 'owner-1')
    expect(notice?.youtubeExtrasSkipped).toEqual(['playlist', 'captions'])
    expect(notice?.youtubeExtrasNote).toBe(youtubeExtrasNote(['playlist', 'captions']))
    expect(notice?.youtubeExtrasNote).toMatch(/YouTube Studio: Content, the video, then Details for the playlist, Subtitles for the captions\.$/)
  })

  it('says nothing with the permission', () => {
    expect(youtubeExtrasNotice('youtube', both, 'yt1', 'owner-review')).toBeNull()
  })

  it('says nothing without a playlist or captions, on another platform, or for another account', () => {
    expect(youtubeExtrasNotice('youtube', { yt1: { title: 'T', playlist: '  ', captions: [] } }, 'yt1', 'owner-1')).toBeNull()
    expect(youtubeExtrasNotice('linkedin', both, 'yt1', 'owner-1')).toBeNull()
    expect(youtubeExtrasNotice('youtube', both, 'yt2', 'owner-1')).toBeNull()
    expect(youtubeExtrasSet(null, 'yt1')).toEqual([])
  })

  it('words one extra on its own', () => {
    expect(youtubeExtrasNote(['playlist'])).toMatch(/without its playlist: adding it .* then Details\.$/)
    expect(youtubeExtrasNote(['captions'])).toMatch(/without its caption tracks: adding it .* then Subtitles\.$/)
  })
})

describe('youtubeExtrasCheck', () => {
  it('reads the workspace owner once, and only for a post that sets an extra', async () => {
    const check = youtubeExtrasCheck('ws1')
    expect(await check('youtube', { yt1: { title: 'T' } }, 'yt1')).toBeNull()
    expect(reads).toEqual([])
    expect((await check('youtube', both, 'yt1'))?.youtubeExtrasSkipped).toEqual(['playlist', 'captions'])
    expect((await check('youtube', both, 'yt1'))?.youtubeExtrasSkipped).toEqual(['playlist', 'captions'])
    expect(reads).toEqual(['ws1'])
  })

  it('uses the account owner the caller holds instead of reading', async () => {
    expect(await youtubeExtrasCheck('ws1')('youtube', both, 'yt1', 'owner-review')).toBeNull()
    expect(reads).toEqual([])
  })

  it('with the permission, nothing', async () => {
    expect(await youtubeExtrasCheck('review')('youtube', both, 'yt1')).toBeNull()
  })

  it('fails open: an unread or missing workspace says nothing', async () => {
    expect(await youtubeExtrasCheck('broken')('youtube', both, 'yt1')).toBeNull()
    expect(await youtubeExtrasCheck('missing')('youtube', both, 'yt1')).toBeNull()
  })
})

describe('the composer', () => {
  const verdict = (extra: Partial<PublishVerdict>): PublishVerdict => ({
    blockers: [],
    dailyCap: null,
    tiktokVideoChecked: false,
    ...extra,
  })

  it('reads the skipped extras off the send verdict, and nothing when absent', () => {
    expect(publishVerdictView(verdict({ youtubeExtrasSkipped: ['playlist', 'captions'] })).youtubeExtrasSkipped).toEqual([
      'playlist',
      'captions',
    ])
    expect(publishVerdictView(verdict({})).youtubeExtrasSkipped).toEqual([])
    expect(publishVerdictView(null).youtubeExtrasSkipped).toEqual([])
  })

  it('has the notice in both languages', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8'))
      for (const key of ['youtubeExtrasPlaylist', 'youtubeExtrasCaptions', 'youtubeExtrasBoth']) {
        expect(messages.compose.validation[key]).toMatch(/YouTube Studio/)
      }
    }
  })
})

describe('every send answer carries it', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  it.each([
    'src/app/api/internal/workspace/[workspaceId]/drafts/route.ts',
    'src/app/api/internal/workspace/[workspaceId]/update-post/route.ts',
    'src/app/api/internal/workspace/[workspaceId]/schedule-post/route.ts',
    'src/app/api/internal/workspace/[workspaceId]/publish-post/route.ts',
    'src/app/api/v1/posts/route.ts',
    'src/lib/api-v1/post-result.ts',
  ])('%s', (path) => {
    expect(read(path)).toMatch(/youtubeExtrasCheck\(/)
  })
})
