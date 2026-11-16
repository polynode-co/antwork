/**
 * A web save keeps the settings the editor has no field for: a YouTube
 * playlist and captions set by the AI were dropped by the first web edit.
 */
import { carriedMetadata } from '@/lib/posts/editor-carried-metadata'

describe('settings the web editor does not show', () => {
  it('are carried per account', () => {
    const stored = {
      yt1: { title: 'T', privacyStatus: 'public', playlist: 'PL1', captions: [{ language: 'en', url: 'https://x.test/a.srt' }] },
      ig1: { publishType: 'timeline', userTags: [{ username: 'a' }] },
      pin1: { boardId: 'b1', link: 'https://shop.test' },
    }
    expect(carriedMetadata(stored)).toEqual({
      yt1: { playlist: 'PL1', captions: [{ language: 'en', url: 'https://x.test/a.srt' }] },
      ig1: { userTags: [{ username: 'a' }] },
    })
  })

  it('leave the keys the editor owns to the editor, so a cleared field stays cleared', () => {
    expect(carriedMetadata({ a: { firstComment: 'hi', threadParts: ['x'], tags: ['t'] } })).toEqual({})
  })

  it('ignore anything that is not settings', () => {
    expect(carriedMetadata(null)).toEqual({})
    expect(carriedMetadata({ a: 'x', b: [1] })).toEqual({})
  })
})
