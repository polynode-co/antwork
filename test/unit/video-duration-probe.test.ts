/**
 * The browser-side duration probe's contract, which is mostly about what it
 * does when it cannot answer.
 *
 * Jest runs in `jest-environment-node`, so there is no `document` here and the
 * decode path cannot be exercised — that is the point of the environment guard
 * being tested first. What can be pinned down is the part that decides whether
 * to decode at all, and the promise that every uncertain answer is `null` or
 * `undefined` rather than a zero that later reads as a real measurement.
 */
import {
  readVideoDurationFromFile,
  resolveVideoDurationForUpload,
} from '@/lib/media/video-duration-probe'

/** A `File` without needing a DOM: only `type` and `name` are ever read. */
function fakeFile(name: string, type: string): File {
  return { name, type } as unknown as File
}

describe('readVideoDurationFromFile', () => {
  it('returns null off the browser rather than throwing', async () => {
    // Runs during SSR and in this suite. A thrown ReferenceError here would
    // take the whole media page down.
    await expect(readVideoDurationFromFile(fakeFile('clip.mp4', 'video/mp4'))).resolves.toBeNull()
  })

  it('does not try to decode a non-video', async () => {
    await expect(readVideoDurationFromFile(fakeFile('photo.jpg', 'image/jpeg'))).resolves.toBeNull()
  })
})

describe('resolveVideoDurationForUpload', () => {
  it('prefers a length the picker already measured', async () => {
    // The composer reads the duration when the file is picked, so the upload
    // should not decode the same bytes a second time.
    await expect(
      resolveVideoDurationForUpload(fakeFile('clip.mp4', 'video/mp4'), 263)
    ).resolves.toBe(263)
  })

  it('ignores a known value that is not a real measurement', async () => {
    // 0, NaN and null all mean "we do not know". None may be stored as a
    // length: `durationSeconds: 0` would read as a measured zero-second video
    // everywhere downstream.
    for (const known of [0, NaN, null, undefined]) {
      await expect(
        resolveVideoDurationForUpload(fakeFile('clip.mp4', 'video/mp4'), known)
      ).resolves.toBeUndefined()
    }
  })

  it('returns undefined for a non-video, without measuring', async () => {
    await expect(
      resolveVideoDurationForUpload(fakeFile('photo.jpg', 'image/jpeg'))
    ).resolves.toBeUndefined()
  })

  it('returns undefined rather than null so it can be spread into a JSON body', async () => {
    // The media save route only writes `durationSeconds` when it is a positive
    // number; `undefined` drops out of JSON.stringify, `null` would not.
    const value = await resolveVideoDurationForUpload(fakeFile('clip.mp4', 'video/mp4'))
    expect(value).toBeUndefined()
    expect(JSON.stringify({ durationSeconds: value })).toBe('{}')
  })
})
