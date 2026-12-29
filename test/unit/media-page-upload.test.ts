/**
 * The Media page's upload (#3515): it showed "Uploading…" and nothing else,
 * so a long video looked stuck and was reloaded away minutes in, over and
 * over. It now runs Compose's upload: progress, the stall watchdog, a guard on
 * leaving, and a failure event that says how far the file got.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { uploadAndRegisterComposeMedia } from '@/lib/media/compose-upload'

const PAGE = readFileSync(
  join(process.cwd(), 'src/app/[locale]/(app)/workspace/[workspaceId]/media/page.tsx'),
  'utf8'
)
const HOOK = readFileSync(join(process.cwd(), 'src/hooks/use-library-upload.ts'), 'utf8')
const uploadFiles = HOOK.slice(HOOK.indexOf('const uploadFiles = async'))

const okFetch = (async () =>
  new Response(JSON.stringify({ id: 'm1' }), { status: 200 })) as unknown as typeof fetch

describe('uploadAndRegisterComposeMedia, as the Media page calls it', () => {
  it('writes the tags it is given, not Compose\'s', async () => {
    const fetchImpl = jest.fn(okFetch)
    await uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: new File([new Uint8Array(4)], 'a.png', { type: 'image/png' }),
      userId: 'u1',
      authToken: undefined,
      tags: [],
      upload: async () => 'https://storage.example/a.png',
      fetchImpl,
    })
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string).tags).toEqual([])
  })

  it('reads the token after the bytes are sent, so a long upload does not register with an expired one', async () => {
    const fetchImpl = jest.fn(okFetch)
    const order: string[] = []
    await uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: new File([new Uint8Array(4)], 'clip.mp4', { type: 'video/mp4' }),
      userId: 'u1',
      authToken: 'stale',
      getAuthToken: async () => {
        order.push('token')
        return 'fresh'
      },
      upload: async () => {
        order.push('upload')
        return 'https://storage.example/clip.mp4'
      },
      fetchImpl,
    })
    expect(order).toEqual(['upload', 'token'])
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer fresh')
  })
})

describe('the Media page upload', () => {
  it('runs through the watchdogged upload with progress', () => {
    expect(uploadFiles).toContain('uploadAndRegisterComposeMedia(')
    expect(uploadFiles).toMatch(/uploadWorkspaceMedia\(id, f, \{ signal, onProgress \}\)/)
    expect(uploadFiles).toContain("tToasts('uploadProgress'")
    expect(PAGE).toContain("t('uploadingPercent'")
  })

  it('asks before the page is left while an upload runs', () => {
    expect(HOOK).toMatch(/if \(!uploading\) return[\s\S]{0,200}addEventListener\('beforeunload'/)
  })

  it('reports size and stage with a failure', () => {
    expect(uploadFiles).toMatch(/reportClientFailure\(result\.reason, 'media_page\.file_select', \{[\s\S]*sizeBytes: file\.size[\s\S]*uploadFailureDetail\(stages\[index\]/)
  })

  it('says when an upload stalled rather than a generic error', () => {
    expect(uploadFiles).toContain("tToasts('uploadTimedOut'")
  })
})
