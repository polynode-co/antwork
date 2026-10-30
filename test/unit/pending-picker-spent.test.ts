/**
 * A picker must never reopen on a session a select already spent. On prd
 * 2026-10-29 a YouTube connect succeeded and the picker came back on the same
 * session; three more clicks were "Session not found" 404s.
 */
// The store is browser-only (it no-ops when `window` is undefined, so server
// renders cannot share it); jest runs in node.
;(globalThis as { window?: unknown }).window = globalThis

import {
  holdPendingPicker,
  isPickerSessionSpent,
  markPickerSessionSpent,
  readPendingPicker,
  releasePendingPicker,
} from '@/lib/connections/pending-picker'

afterEach(() => releasePendingPicker())

it('a spent session is no longer restored on remount', () => {
  holdPendingPicker('youtube', 's1')
  expect(readPendingPicker()).toEqual({ platform: 'youtube', sessionId: 's1' })
  markPickerSessionSpent('s1')
  expect(readPendingPicker()).toBeNull()
})

it('a stale select/sessionId pair cannot hold it again', () => {
  markPickerSessionSpent('s2')
  holdPendingPicker('youtube', 's2')
  expect(readPendingPicker()).toBeNull()
  expect(isPickerSessionSpent('s2')).toBe(true)
})

it('a new session from a fresh OAuth round trip still opens', () => {
  markPickerSessionSpent('s3')
  holdPendingPicker('youtube', 's4')
  expect(readPendingPicker()).toEqual({ platform: 'youtube', sessionId: 's4' })
})
