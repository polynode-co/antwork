/**
 * TikTok refuses FILE_UPLOAD init with `invalid_params: The chunk size is
 * invalid` when chunk_size is outside 5-64 MB (a whole video under 5 MB is the
 * exception). The publisher sent every video as one chunk, so a video over
 * 64 MB failed (prd, 2026-10-16). These pin the plan across edge sizes.
 */
import {
  planTikTokChunks,
  TIKTOK_CHUNK_BYTES,
  TIKTOK_MAX_CHUNKS,
  TIKTOK_MAX_CHUNK_BYTES,
  TIKTOK_MAX_FINAL_CHUNK_BYTES,
  TIKTOK_MIN_CHUNK_BYTES,
} from '@/lib/platforms/tiktok/chunk-plan'

const MB = 1024 * 1024

/** Every rule from TikTok's media transfer guide, checked against one plan. */
function assertValidPlan(size: number) {
  const plan = planTikTokChunks(size)
  expect(plan.videoSize).toBe(size)
  expect(plan.totalChunkCount).toBe(Math.floor(size / plan.chunkSize))
  expect(plan.chunks).toHaveLength(plan.totalChunkCount)
  expect(plan.totalChunkCount).toBeGreaterThanOrEqual(1)
  expect(plan.totalChunkCount).toBeLessThanOrEqual(TIKTOK_MAX_CHUNKS)

  if (size < TIKTOK_MIN_CHUNK_BYTES) {
    expect(plan.chunkSize).toBe(size)
    expect(plan.totalChunkCount).toBe(1)
  } else {
    expect(plan.chunkSize).toBeGreaterThanOrEqual(TIKTOK_MIN_CHUNK_BYTES)
    expect(plan.chunkSize).toBeLessThanOrEqual(TIKTOK_MAX_CHUNK_BYTES)
  }
  if (size > TIKTOK_MAX_CHUNK_BYTES) expect(plan.totalChunkCount).toBeGreaterThan(1)

  // Contiguous, in order, covering every byte exactly once.
  let next = 0
  plan.chunks.forEach((chunk, i) => {
    const last = i === plan.chunks.length - 1
    expect(chunk.start).toBe(next)
    expect(chunk.length).toBe(chunk.end - chunk.start + 1)
    expect(chunk.contentRange).toBe(`bytes ${chunk.start}-${chunk.end}/${size}`)
    if (last) {
      expect(chunk.length).toBeGreaterThanOrEqual(plan.chunkSize)
      expect(chunk.length).toBeLessThanOrEqual(TIKTOK_MAX_FINAL_CHUNK_BYTES)
    } else {
      expect(chunk.length).toBe(plan.chunkSize)
    }
    next = chunk.end + 1
  })
  expect(next).toBe(size)
  return plan
}

describe('planTikTokChunks', () => {
  it.each([
    ['1 byte', 1],
    ['just under 5 MB', 5 * MB - 1],
    ['exactly 5 MB', 5 * MB],
    ['5 MB + 1', 5 * MB + 1],
    ['30 MB', 30 * MB],
    ['exactly 64 MB', 64 * MB],
    ['64 MB + 1', 64 * MB + 1],
    ['64 MB + small remainder', 64 * MB + 123_456],
    ['an exact multiple of the chunk size', 10 * TIKTOK_CHUNK_BYTES],
    ['multiple + 1 byte', 10 * TIKTOK_CHUNK_BYTES + 1],
    ['multiple - 1 byte', 10 * TIKTOK_CHUNK_BYTES - 1],
    ['500 MB', 500 * MB + 7],
    ['4 GB', 4 * 1024 * MB],
  ])('satisfies every TikTok rule for %s', (_label, size) => {
    assertValidPlan(size)
  })

  it('sends a video under 5 MB whole', () => {
    const plan = planTikTokChunks(3 * MB)
    expect(plan).toMatchObject({ chunkSize: 3 * MB, totalChunkCount: 1 })
    expect(plan.chunks[0].contentRange).toBe(`bytes 0-${3 * MB - 1}/${3 * MB}`)
  })

  it('folds a small remainder into the last chunk instead of a short extra chunk', () => {
    const size = 64 * MB + 100
    const plan = planTikTokChunks(size)
    expect(plan.chunkSize).toBe(TIKTOK_CHUNK_BYTES)
    expect(plan.totalChunkCount).toBe(6)
    const last = plan.chunks[5]
    expect(last.start).toBe(5 * TIKTOK_CHUNK_BYTES)
    expect(last.contentRange).toBe(`bytes ${5 * TIKTOK_CHUNK_BYTES}-${size - 1}/${size}`)
  })

  it('refuses an empty or unknown size rather than declaring video_size 0', () => {
    expect(() => planTikTokChunks(0)).toThrow()
    expect(() => planTikTokChunks(NaN)).toThrow()
    expect(() => planTikTokChunks(-1)).toThrow()
  })

  it('refuses a video over 4 GB', () => {
    expect(() => planTikTokChunks(4 * 1024 * MB + 1)).toThrow(/4 GB/)
  })
})
