/**
 * @jest-environment jsdom
 */
/**
 * The composer asks before a reload or close while a media upload runs, as
 * the Media page does (#3745): the resumable session lives in memory, so
 * leaving mid-upload loses the file. The guard follows the upload, not the
 * page, so leaving the composer for another page of the app keeps it armed
 * until the upload settles.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { uploadsHoldingLeaveGuard, whileUploading } from '@/lib/media/upload-leave-guard'
import { uploadAndRegisterComposeMedia } from '@/lib/media/compose-upload'

/** Whether the browser would ask before unloading the page now. */
function leaveIsPrevented(): boolean {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('whileUploading', () => {
  it('asks before leaving while the upload runs, and not after it lands', async () => {
    const upload = deferred<string>()
    const running = whileUploading(() => upload.promise)
    expect(leaveIsPrevented()).toBe(true)
    upload.resolve('https://storage.example/a.mp4')
    await expect(running).resolves.toBe('https://storage.example/a.mp4')
    expect(leaveIsPrevented()).toBe(false)
    expect(uploadsHoldingLeaveGuard()).toBe(0)
  })

  it('lets go when the upload fails', async () => {
    const upload = deferred<string>()
    const running = whileUploading(() => upload.promise)
    expect(leaveIsPrevented()).toBe(true)
    upload.reject(new Error('stalled'))
    await expect(running).rejects.toThrow('stalled')
    expect(leaveIsPrevented()).toBe(false)
  })

  it('stays armed until the last of several uploads settles', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const a = whileUploading(() => first.promise)
    const b = whileUploading(() => second.promise)
    first.resolve('a')
    await a
    expect(leaveIsPrevented()).toBe(true)
    second.resolve('b')
    await b
    expect(leaveIsPrevented()).toBe(false)
  })
})

describe('the composer upload entry points', () => {
  it('uploadAndRegisterComposeMedia holds the guard through the library write', async () => {
    const register = deferred<Response>()
    const fetchImpl = jest.fn(() => register.promise) as unknown as typeof fetch
    const running = uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: new File([new Uint8Array(4)], 'clip.mp4', { type: 'video/mp4' }),
      userId: 'u1',
      authToken: undefined,
      upload: async () => 'https://storage.example/clip.mp4',
      fetchImpl,
    })
    expect(leaveIsPrevented()).toBe(true)
    // Bytes are stored, the library write is still out: leaving now loses it.
    await new Promise((r) => setTimeout(r, 0))
    expect(fetchImpl).toHaveBeenCalled()
    expect(leaveIsPrevented()).toBe(true)
    // jsdom has no `Response`; the write only reads `ok`.
    register.resolve({ ok: true, status: 200 } as Response)
    await running
    expect(leaveIsPrevented()).toBe(false)
  })

  it('the compose page wraps the uploads it starts at save time', () => {
    const page = readFileSync(
      join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx'),
      'utf8'
    )
    expect(page).toContain('await whileUploading(() => Promise.all(uploadPromises))')
  })
})
