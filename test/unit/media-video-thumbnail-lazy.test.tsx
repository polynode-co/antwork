/**
 * #3383: every video card in the media library mounted
 * `<video src preload="metadata">` at once, so a page of 48 cards fetched 48
 * videos through the media proxy before anyone scrolled. A video tile now
 * carries no `src` until it is near the viewport.
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MediaThumbnail } from '@/components/media/media-card'

const file = {
  id: 'm1',
  name: 'clip.mp4',
  url: 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2Fclip.mp4?alt=media',
  type: 'video' as const,
  size: 4_000_000,
  usedInPosts: 0,
  uploadedAt: new Date(),
}

describe('MediaThumbnail for a video', () => {
  it('renders the element without a source until it is seen', () => {
    const html = renderToStaticMarkup(<MediaThumbnail file={file} kind="video" sizes="200px" />)
    expect(html).toContain('<video')
    expect(html).not.toContain('src=')
    expect(html).toContain('preload="metadata"')
  })
})
