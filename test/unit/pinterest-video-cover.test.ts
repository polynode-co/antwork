/**
 * A Pinterest video pin needs a cover. An image attached to the same post is
 * the cover; otherwise Pinterest picks a frame (`cover_image_key_frame_time`,
 * Pinterest v5 OpenAPI `PinMediaSourceVideoID`).
 *
 * The old fallback sent a stored base64 thumbnail as `cover_image_base64`, a
 * field Pinterest does not have, and only the removed MCP-App media picker ever
 * stored that thumbnail, so a video-only pin failed.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))
jest.mock('@/lib/platforms/common/image-processor', () => ({ adaptAndUploadForPlatform: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn(), getPinterestApiBaseUrl: () => 'https://api.pinterest.com/v5' }))

import { PINTEREST_COVER_KEY_FRAME_SECONDS, pinterestVideoCover } from '@/lib/platforms/pinterest/publisher'

const storage = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`

describe('pinterestVideoCover', () => {
  const video = storage('workspaces/ws/media/clip.mp4')

  it('uses an image attached alongside the video', () => {
    const image = storage('workspaces/ws/media/cover.jpg')
    expect(pinterestVideoCover([video, image], video)).toEqual({ cover_image_url: image })
  })

  it('lets Pinterest take a frame when only the video is attached', () => {
    expect(pinterestVideoCover([video], video)).toEqual({ cover_image_key_frame_time: PINTEREST_COVER_KEY_FRAME_SECONDS })
  })

  it('never sends the non-existent cover_image_base64 field', () => {
    expect(JSON.stringify(pinterestVideoCover([video], video))).not.toContain('cover_image_base64')
  })

  it('skips the first frame, which is often black', () => {
    expect(PINTEREST_COVER_KEY_FRAME_SECONDS).toBeGreaterThan(0)
  })
})

describe('pinterestVideoCover with real-shaped URLs', () => {
  it('finds an attached image behind a Firebase Storage token URL', () => {
    const video = 'https://firebasestorage.googleapis.com/v0/b/b/o/ws%2Fclip.mp4?alt=media&token=abc'
    const image = 'https://firebasestorage.googleapis.com/v0/b/b/o/ws%2Fcover.png?alt=media&token=def'
    expect(pinterestVideoCover([image, video], video)).toEqual({ cover_image_url: image })
  })

  it('does not take a second video as the cover', () => {
    const video = 'https://firebasestorage.googleapis.com/v0/b/b/o/ws%2Fa.mp4?alt=media&token=1'
    const other = 'https://firebasestorage.googleapis.com/v0/b/b/o/ws%2Fb.mov?alt=media&token=2'
    expect(pinterestVideoCover([video, other], video)).toEqual({ cover_image_key_frame_time: PINTEREST_COVER_KEY_FRAME_SECONDS })
  })
})
