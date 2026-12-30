/**
 * @jest-environment jsdom
 */
/** The library's video details: a suggested time is offered only where a page uses it, and is never lost by hiding it. */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: { getIdToken: async () => 'token' } }) }))
jest.mock('@/components/youtube/zoned-time-field', () => ({ ZonedTimeField: ({ id }: { id: string }) => <input id={id} /> }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))

import { VideoDetailsDialog } from '@/components/media/video-details-dialog'
import { offersVideoDetails } from '@/lib/media/video-details'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const AT = '2027-01-14T16:00:00.000Z'
const file = { id: 'm1', name: 'clip.mp4', title: 'Hot honey', description: null, suggestedAt: AT }
let root: Root
const send = jest.fn(async (_url: string, _init: { body: string }) => ({ ok: true }))

async function saved(withTime: boolean) {
  await act(async () =>
    root.render(<VideoDetailsDialog workspaceId="ws" file={file} withTime={withTime} timeZone="Europe/Madrid" onClose={() => undefined} onSaved={() => undefined} />),
  )
  const shown = document.getElementById('video-time') !== null
  await act(async () => {
    document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  return { shown, body: JSON.parse(send.mock.calls[0][1].body) }
}

beforeEach(() => {
  send.mockClear()
  global.fetch = send as unknown as typeof fetch
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
})

it('hides the time while no page uses it, and leaves the stored one alone', async () => {
  expect(await saved(false)).toEqual({ shown: false, body: { mediaId: 'm1', title: 'Hot honey', description: null } })
})

it('shows and saves the time with the page that uses it', async () => {
  expect(await saved(true)).toEqual({ shown: true, body: { mediaId: 'm1', title: 'Hot honey', description: null, suggestedAt: AT } })
})

it('is offered with the page, or for a title or a description, not for a time alone', () => {
  expect(offersVideoDetails({}, true)).toBe(true)
  expect(offersVideoDetails({ title: 'Hot honey' }, false)).toBe(true)
  expect(offersVideoDetails({ description: 'x' }, false)).toBe(true)
  expect(offersVideoDetails({ suggestedAt: AT }, false)).toBe(false)
})
