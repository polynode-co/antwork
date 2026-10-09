import { isImageUrl, isPdfUrl, isVideoUrl } from '@/components/posts/shared/table-utils'

// The URL shapes stored posts carry.
const FIREBASE = (file: string) =>
  `https://firebasestorage.googleapis.com/v0/b/antwork-app-prd-01.firebasestorage.app/o/workspaces%2Fws1%2Fmedia%2F${file}?alt=media&token=abc-123`
const PROXIED = (url: string) => `/api/image/proxy?url=${encodeURIComponent(url)}`

describe('media URL kind', () => {
  it('reads a Firebase video as a video, not an image', () => {
    // The details modal rendered these into an <img> and hid them.
    expect(isVideoUrl(FIREBASE('upload-1779359586108.mp4'))).toBe(true)
    expect(isImageUrl(FIREBASE('upload-1779359586108.mp4'))).toBe(false)
  })

  it('reads a Firebase image and PDF by their real extension', () => {
    expect(isImageUrl(FIREBASE('upload-1.png'))).toBe(true)
    expect(isPdfUrl(FIREBASE('1700000000000-EXAMPLE-CO.pdf'))).toBe(true)
  })

  it('sees through the image proxy', () => {
    expect(isVideoUrl(PROXIED(FIREBASE('clip.mp4')))).toBe(true)
  })

  it('ignores the query string on a signed GCS URL', () => {
    const signed = 'https://storage.googleapis.com/bucket/workspaces/ws/media/generated-image-1.png?GoogleAccessId=x&Expires=1&Signature=y'
    expect(isImageUrl(signed)).toBe(true)
    expect(isVideoUrl(signed)).toBe(false)
  })

  it('handles plain external URLs', () => {
    expect(isVideoUrl('https://example.com/videos/training.mp4')).toBe(true)
    expect(isImageUrl('https://example.org/photos/cupping.jpg')).toBe(true)
    expect(isPdfUrl('https://example.net/memos/q1-2026.pdf')).toBe(true)
  })
})
