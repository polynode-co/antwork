/**
 * The page behind the link of the data deletion email: it says what will be
 * deleted and when, in both languages, and only its button (a POST) confirms.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return { getAdminDb: () => store }
})
jest.mock('next-intl/server', () => ({ setRequestLocale: () => undefined }))
jest.mock('@/i18n/routing', () => ({
  redirect: ({ href, locale }: { href: string; locale: string }) => {
    throw new Error(`redirect ${locale} ${href}`)
  },
}))
jest.mock('@/components/landing/ai-native/landing-header', () => ({ LandingHeader: () => null }))
jest.mock('@/components/landing/ai-native/landing-footer', () => ({ LandingFooter: () => null }))

import DataDeletionConfirmPage from '@/app/[locale]/(public)/data-deletion-confirm/page'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()

const render = async (locale: string, token?: string) =>
  renderToStaticMarkup(
    await DataDeletionConfirmPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({ token }) }),
  )

beforeEach(() => {
  db.data.clear()
  db.seed('dataDeletionVerifications', 'tok', { email: 'a@example.com', userId: 'owner', verified: false })
  db.seed('social_accounts', 'yt', { platform: 'youtube', ownerId: 'owner' })
  db.seed('social_accounts', 'li', { platform: 'linkedin', ownerId: 'owner' })
  db.seed('social_accounts', 'not-theirs', { platform: 'facebook', ownerId: 'someone' })
})

it.each([
  ['en', ['Nothing has been deleted yet', '1 connected YouTube channel', 'about 3 days after you confirm', 'reviewed by hand', 'LinkedIn', 'Confirm deletion']],
  ['es', ['Todavía no se ha eliminado nada', '1 canal de YouTube conectado', 'unos 3 días después de que confirmes', 'se revisan a mano', 'LinkedIn', 'Confirmar eliminación']],
])('says what goes and when, and confirms with a POST (%s)', async (locale, said) => {
  const before = JSON.stringify([...db.data.values()].map((docs) => [...docs]))
  const html = await render(locale, 'tok')
  for (const text of said) expect(html).toContain(text)
  expect(html).not.toContain('Facebook')
  expect(html).toContain('<form action="/api/data-deletion-request/verify" method="post">')
  expect(html).toContain('<input type="hidden" name="token" value="tok"/>')
  expect(JSON.stringify([...db.data.values()].map((docs) => [...docs]))).toBe(before)
})

it('does not announce a YouTube deletion when there is no channel left to delete', async () => {
  db.seed('social_accounts', 'yt', { platform: 'youtube', ownerId: 'owner', youtubeDataDeletedAt: new Date() })
  expect(await render('en', 'tok')).not.toContain('YouTube')
})

it.each([
  [undefined, 'missing_token'],
  ['unknown', 'invalid_token'],
  ['a/b', 'invalid_token'],
  ['used', 'already_verified'],
  ['old', 'token_expired'],
])('sends a link that cannot be used (%s) back to the request page', async (token, problem) => {
  db.seed('dataDeletionVerifications', 'used', { email: 'a@example.com', userId: 'owner', verified: true })
  db.seed('dataDeletionVerifications', 'old', { email: 'a@example.com', userId: 'owner', expiresAt: { toDate: () => new Date(0) } })
  await expect(render('es', token)).rejects.toThrow(`redirect es /data-deletion-request?error=${problem}`)
  expect(db.read('dataDeletionVerifications', 'old')).toBeDefined()
})
