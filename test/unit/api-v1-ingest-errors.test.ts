/** `src/lib/api-v1/ingest-errors.ts`: a Google Drive `private_link` says why Drive withheld the file. */

import { ingestFailureAnswer } from '@/lib/api-v1/ingest-errors'

describe('ingestFailureAnswer private_link', () => {
  it('names the sharing fix for a Restricted Drive file', () => {
    const a = ingestFailureAnswer({ code: 'private_link', provider: 'google_drive', reason: 'restricted' })
    expect(a).toMatchObject({ status: 400, code: 'private_link' })
    expect(a.message).toMatch(/General access is Restricted/)
    expect(a.message).toMatch(/Anyone with the link/)
  })

  it('does not send a quota-limited or deleted file to the sharing setting', () => {
    expect(ingestFailureAnswer({ code: 'private_link', provider: 'google_drive', reason: 'quota_exceeded' }).message).toMatch(/sharing is fine/)
    expect(ingestFailureAnswer({ code: 'private_link', provider: 'google_drive', reason: 'not_found' }).message).toMatch(/does not exist/)
  })

  it('keeps the per-drive wording when no reason is known', () => {
    expect(ingestFailureAnswer({ code: 'private_link', provider: 'dropbox' }).message).toMatch(/^Dropbox did not hand over/)
    expect(ingestFailureAnswer({ code: 'private_link', provider: 'google_drive' }).message).toMatch(/^Google Drive did not hand over/)
  })
})
