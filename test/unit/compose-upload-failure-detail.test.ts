import {
  uploadAndRegisterComposeMedia,
  uploadFailureDetail,
  type ComposeUploadStage,
} from '@/lib/media/compose-upload'

/**
 * A failed Compose upload says where it stopped.
 *
 * On 2026-10-12 six small images failed twice as `client_flow_failed` with only
 * `reason: network`. Nothing reached our server, so neither the event nor the
 * logs could say whether the token refresh, the signed-URL request or the
 * storage PUT had failed.
 */

const file = (name: string, type: string) => new File([new Uint8Array(16)], name, { type })

const okFetch = (async () =>
  new Response(JSON.stringify({ id: 'm1' }), { status: 200 })) as unknown as typeof fetch

describe('uploadFailureDetail', () => {
  it('keeps the error name, code and message alongside the stage', () => {
    const error = Object.assign(new TypeError('Failed to fetch'), { code: 'auth/network-request-failed' })
    expect(uploadFailureDetail('prepare', error)).toEqual({
      stage: 'prepare',
      errorName: 'TypeError',
      errorCode: 'auth/network-request-failed',
      errorMessage: 'Failed to fetch',
    })
  })

  it('never sends a URL, which for a storage upload is a signed one', () => {
    const error = new Error(
      'Upload failed (403) for https://storage.googleapis.com/bucket/media/a.png?X-Goog-Signature=abc123 now'
    )
    const detail = uploadFailureDetail('upload', error)
    expect(detail.errorMessage).toBe('Upload failed (403) for <url> now')
    expect(detail.errorMessage).not.toContain('X-Goog-Signature')
  })

  it('caps the message at 200 characters', () => {
    expect(uploadFailureDetail('register', new Error('x'.repeat(500))).errorMessage).toHaveLength(200)
  })

  it('handles a rejection that is not an Error', () => {
    expect(uploadFailureDetail('upload', 'boom')).toEqual({ stage: 'upload', errorMessage: 'boom' })
    expect(uploadFailureDetail('upload', null)).toEqual({ stage: 'upload' })
  })
})

describe('uploadAndRegisterComposeMedia stages', () => {
  it('reports the upload before it starts and the register before the POST', async () => {
    const order: string[] = []
    await uploadAndRegisterComposeMedia({
      workspaceId: 'w1',
      file: file('a.png', 'image/png'),
      userId: 'u1',
      authToken: 'tok',
      upload: async () => {
        order.push('upload ran')
        return 'https://storage.example/a.png'
      },
      fetchImpl: (async (...args: Parameters<typeof fetch>) => {
        order.push('register ran')
        return okFetch(...args)
      }) as typeof fetch,
      onStage: (stage) => order.push(`stage:${stage}`),
    })
    expect(order).toEqual(['stage:upload', 'upload ran', 'stage:register', 'register ran'])
  })

  it('leaves the stage at upload when the storage upload rejects', async () => {
    let stage: ComposeUploadStage = 'prepare'
    await expect(
      uploadAndRegisterComposeMedia({
        workspaceId: 'w1',
        file: file('a.png', 'image/png'),
        userId: 'u1',
        authToken: 'tok',
        upload: async () => {
          throw new TypeError('Failed to fetch')
        },
        fetchImpl: okFetch,
        onStage: (s) => {
          stage = s
        },
      })
    ).rejects.toThrow('Failed to fetch')
    expect(stage).toBe('upload')
  })
})
