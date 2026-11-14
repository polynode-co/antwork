/**
 * LinkedIn videos and PDFs stream from Storage into the upload URL.
 *
 * The publisher downloaded the whole file into a Buffer and copied it into an
 * ArrayBuffer: a large video held twice can take the app instance out of
 * memory mid-publish (#2927), and a killed publish can leave a post stuck
 * (#2924).
 */
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.join(process.cwd(), 'src/lib/platforms/linkedin/publisher.ts'), 'utf8')

describe('LinkedIn media upload memory', () => {
  it('downloads a whole file only for an image, or a file with no known size', () => {
    const downloads = src.match(/await file\.download\(\)/g) ?? []
    expect(downloads).toHaveLength(2)
    const imageBranch = src.indexOf('if (isImage && !isVideo && !isPdf) {')
    const noSize = src.indexOf('} else if (size <= 0) {')
    expect(imageBranch).toBeGreaterThan(-1)
    expect(noSize).toBeGreaterThan(imageBranch)
    expect(src.indexOf('await file.download()')).toBeGreaterThan(imageBranch)
  })

  it('streams everything else with its exact length', () => {
    expect(src).toContain("from '../common/storage-stream'")
    expect(src).toContain('body: storageRangeBody(file, 0, size - 1)')
    expect(src).toContain("'Content-Length': String(size)")
  })

  it('sends both the document and the asset upload through the same body', () => {
    const uploads = src.match(/await fetch\(uploadUrl, uploadInit\(/g) ?? []
    expect(uploads).toHaveLength(2)
    expect(src).not.toMatch(/body: arrayBuffer/)
  })
})
