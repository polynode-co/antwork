/**
 * What "Add from a link" and a pasted image link say when the ingest route
 * refused the link: its own text per code, not one
 * "couldn't add that image" for every reason.
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { ApiResponseError } from '@/lib/client-failure'
import { linkFailureText } from '@/lib/media/link-failure'
import { MAX_IMAGE_UPLOAD_BYTES } from '@/lib/media/upload-limits'
import { ingestFailureAnswer } from '@/lib/api-v1/ingest-errors'
import type { IngestFailureCode } from '@/lib/media/ingest-url'

const refused = (body: Record<string, unknown>, status = 400) =>
  new ApiResponseError('x', status, 'x', body.code as string, body)

describe('linkFailureText', () => {
  it('says a web page is a web page', () => {
    expect(linkFailureText(refused({ code: 'not_a_file' }))).toEqual({ key: 'notAFile' })
  })

  it('says how to share a private drive link, per drive and per Drive reason', () => {
    expect(linkFailureText(refused({ code: 'private_link', provider: 'dropbox' })).key).toBe('privateDropbox')
    expect(linkFailureText(refused({ code: 'private_link', provider: 'onedrive' })).key).toBe('privateOneDrive')
    expect(linkFailureText(refused({ code: 'private_link', provider: 'google_docs' })).key).toBe('privateGoogleDocs')
    expect(linkFailureText(refused({ code: 'private_link' })).key).toBe('privateGoogleDrive')
    expect(linkFailureText(refused({ code: 'private_link', provider: 'google_drive', reason: 'restricted' })).key).toBe(
      'driveRestricted'
    )
    expect(linkFailureText(refused({ code: 'private_link', provider: 'google_drive', reason: 'not_found' })).key).toBe(
      'driveNotFound'
    )
  })

  it('names the design tool', () => {
    expect(linkFailureText(refused({ code: 'design_link', provider: 'invideo' }))).toEqual({
      key: 'designLink',
      values: { tool: 'InVideo' },
    })
  })

  it('tells an image over the image cap from a file over the link cap', () => {
    expect(linkFailureText(refused({ code: 'too_large', maxSize: MAX_IMAGE_UPLOAD_BYTES }))).toEqual({
      key: 'imageTooLarge',
      values: { limit: 10 },
    })
    expect(linkFailureText(refused({ code: 'too_large', maxSize: 100 * 1024 * 1024 }))).toEqual({
      key: 'tooLargeForLink',
      values: { limit: 100 },
    })
    expect(linkFailureText(refused({ code: 'too_large' })).key).toBe('tooLarge')
  })

  it('carries the host status when there is one', () => {
    expect(linkFailureText(refused({ code: 'remote_http_error', hostStatus: 403 }))).toEqual({
      key: 'hostErrorWithStatus',
      values: { status: 403 },
    })
    expect(linkFailureText(refused({ code: 'remote_http_error' })).key).toBe('hostError')
  })

  it('falls back to the generic text for no code, an unknown code, or a network failure', () => {
    expect(linkFailureText(refused({ code: 'storage_failed' }, 500)).key).toBe('generic')
    expect(linkFailureText(refused({ code: 'something_new' })).key).toBe('generic')
    expect(linkFailureText(new TypeError('Failed to fetch')).key).toBe('generic')
    expect(linkFailureText(undefined).key).toBe('generic')
  })
})

describe('the texts', () => {
  const read = (locale: string) =>
    JSON.parse(readFileSync(join(process.cwd(), `src/messages/${locale}.json`), 'utf8')).media.paste

  // Every code the route can answer for a link, with the details it carries.
  const LINK_CODES: IngestFailureCode[] = [
    'remote_http_error',
    'not_a_file',
    'unsupported_type',
    'too_large',
    'empty_file',
    'blocked_url',
    'fetch_timeout',
    'fetch_failed',
    'private_link',
    'folder_link',
    'design_link',
    'storage_failed',
  ]
  const bodies: Record<string, unknown>[] = [
    ...LINK_CODES.map((code) => ({ code: ingestFailureAnswer({ code }).code })),
    { code: 'private_link', provider: 'google_drive', reason: 'restricted' },
    { code: 'private_link', provider: 'google_drive', reason: 'not_found' },
    { code: 'private_link', provider: 'google_drive', reason: 'quota_exceeded' },
    { code: 'private_link', provider: 'google_docs' },
    { code: 'private_link', provider: 'dropbox' },
    { code: 'private_link', provider: 'onedrive' },
    { code: 'too_large', maxSize: MAX_IMAGE_UPLOAD_BYTES },
    { code: 'too_large', maxSize: 100 * 1024 * 1024 },
    { code: 'remote_http_error', hostStatus: 404 },
    { code: 'url_ingest_rate_limited' },
  ]

  it.each(['en', 'es'])('%s has a text for every refusal', (locale) => {
    const paste = read(locale)
    for (const body of bodies) {
      const { key } = linkFailureText(refused(body))
      expect([body.code, paste.failures[key]]).toEqual([body.code, expect.any(String)])
    }
  })

  it.each(['en', 'es'])('%s never calls a fetched file an image, outside the image-only text', (locale) => {
    const paste = read(locale)
    const image = locale === 'en' ? /\bimage\b/i : /\bimagen\b/i
    for (const key of ['fetching', 'fetched', 'fetchFailed']) expect(paste[key]).not.toMatch(image)
    for (const [key, text] of Object.entries(paste.failures as Record<string, string>)) {
      if (key === 'imageTooLarge' || key === 'notAFile') continue
      expect([key, text]).not.toEqual([key, expect.stringMatching(image)])
    }
  })
})
