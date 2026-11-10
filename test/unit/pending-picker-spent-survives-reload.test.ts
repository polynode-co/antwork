/**
 * Another network's OAuth is a full page load: module state starts empty. On
 * prd 2026-11-09 a YouTube channel connected, the user went on to connect
 * TikTok, and Connections came back with the spent YouTube session, opening the
 * picker onto a 404. The spent ids now live in the tab's sessionStorage.
 */
const store = new Map<string, string>()
;(globalThis as { window?: unknown }).window = {
  sessionStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  },
}

type PickerModule = typeof import('@/lib/connections/pending-picker')

function freshPageLoad(): PickerModule {
  let mod: PickerModule | undefined
  jest.isolateModules(() => {
    mod = jest.requireActual('@/lib/connections/pending-picker') as PickerModule
  })
  return mod!
}

it('a session spent before an OAuth reload is still spent after it', () => {
  freshPageLoad().markPickerSessionSpent('youtube_1794245129665_x')
  const afterReload = freshPageLoad()
  expect(afterReload.isPickerSessionSpent('youtube_1794245129665_x')).toBe(true)
  afterReload.holdPendingPicker('youtube', 'youtube_1794245129665_x')
  expect(afterReload.readPendingPicker()).toBeNull()
})

it('a new session after the reload still opens', () => {
  const page = freshPageLoad()
  page.holdPendingPicker('youtube', 'youtube_new')
  expect(page.readPendingPicker()).toEqual({ platform: 'youtube', sessionId: 'youtube_new' })
})
