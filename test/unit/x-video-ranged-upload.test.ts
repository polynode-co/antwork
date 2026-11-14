/**
 * X videos are read from storage one 4 MB chunk at a time during the chunked
 * upload, never downloaded whole (#2929). A 100 MiB video held twice can
 * exhaust an instance's memory (#2927); X takes videos up to 512 MB.
 */
import fs from 'node:fs'
import path from 'node:path'

const src = fs.readFileSync(path.join(process.cwd(), 'src/lib/platforms/x/publisher.ts'), 'utf8')

describe('X video upload memory', () => {
  it('does not download a video whole', () => {
    expect(src).toContain('const streamVideo = isVideo && size > 0;')
    expect(src).toContain('streamVideo ? Buffer.alloc(0) : (await file.download())[0]')
  })

  it('reads each APPEND chunk as a storage range (end inclusive)', () => {
    expect(src).toContain('readChunk: (start: number, end: number) => Promise<Buffer>')
    expect(src).toContain('await readChunk(start, end)')
    expect(src).toContain('(await file.download({ start, end: end - 1 }))[0]')
    expect(src).not.toMatch(/arrayBuffer\.slice\(start, end\)/)
  })

  it('checks the 140-second cap from the stored header, not the bytes', () => {
    expect(src).toContain('await readStoredVideoDurationSeconds(file, size)')
  })
})
