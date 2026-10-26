/**
 * A LinkedIn PDF carousel is its own post type: the publisher sends the
 * document alone on /rest/posts, so photos or a video beside it were uploaded
 * and then dropped with no error. The rules now say a document mixes with
 * nothing, and the shared check refuses the combination everywhere.
 */
import {
  findMediaMixProblem,
  findMediaMixProblemForUrls,
  mediaMixMessage,
  getPlatformSpecs,
} from '@/lib/platforms/common/media-specs'

const pdf = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fw%2Fmedia%2Fdeck.pdf?alt=media'
const jpg = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fw%2Fmedia%2Fa.jpg?alt=media'
const mp4 = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fw%2Fmedia%2Fv.mp4?alt=media'

describe('LinkedIn PDF carousels take no other media', () => {
  it('the rules say a document mixes with nothing', () => {
    const specs = getPlatformSpecs('linkedin')!
    expect(specs.canMixDocumentWithMedia).toBe(false)
    expect(specs.mediaTypes.document?.canMixWith).toEqual([])
    expect(specs.mediaTypes.image?.canMixWith).not.toContain('document')
  })

  it('refuses a PDF with photos or a video, by type and by URL', () => {
    expect(findMediaMixProblem('linkedin', ['document', 'image'])?.kind).toBe('document_and_media')
    expect(findMediaMixProblemForUrls('linkedin', [pdf, jpg, jpg])).toEqual({
      kind: 'document_and_media',
      videoCount: 0,
      photoCount: 2,
    })
    expect(findMediaMixProblemForUrls('linkedin', [mp4, pdf])?.kind).toBe('document_and_media')
  })

  it('says what to do in one sentence', () => {
    const mix = findMediaMixProblemForUrls('linkedin', [pdf, jpg])!
    expect(mediaMixMessage('linkedin', mix)).toBe(
      'LinkedIn posts take a PDF on its own, not with photos or a video. Remove the PDF or the other media.',
    )
  })

  it('leaves a PDF alone, photos alone and other platforms untouched', () => {
    expect(findMediaMixProblemForUrls('linkedin', [pdf])).toBeNull()
    expect(findMediaMixProblemForUrls('linkedin', [jpg, jpg, jpg])).toBeNull()
    expect(findMediaMixProblemForUrls('instagram', [jpg, mp4])).toBeNull()
  })

  it('the LinkedIn publisher refuses it before uploading anything', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const src = require('node:fs').readFileSync(
      require('node:path').join(process.cwd(), 'src/lib/platforms/linkedin/publisher.ts'),
      'utf8',
    ) as string
    const guard = src.indexOf("findMediaMixProblemForUrls('linkedin'")
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(src.indexOf('initializeUpload'))
  })
})
