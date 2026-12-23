/**
 * The status page for a request that matched nothing: it says so in both
 * languages, gives the address to ask by email, and claims no deletion.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { SUPPORT_EMAIL } from '@/lib/support/contact'

jest.mock('next-intl/server', () => ({ setRequestLocale: () => undefined }))
jest.mock('@/i18n/routing', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}))
jest.mock('@/components/landing/ai-native/landing-header', () => ({ LandingHeader: () => null }))
jest.mock('@/components/landing/ai-native/landing-footer', () => ({ LandingFooter: () => null }))
jest.mock('@/components/data-deletion/copy-confirmation-code', () => ({ CopyConfirmationCode: () => null }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/services/facebook-data-deletion-service', () => ({
  FacebookDataDeletionService: {
    getDeletionStatus: async () => ({ confirmationCode: 'meta1', status: 'no_match', requestedAt: new Date(0) }),
  },
}))

import DataDeletionStatusPage from '@/app/[locale]/(public)/data-deletion-status/page'

const render = async (locale: string) =>
  renderToStaticMarkup(
    await DataDeletionStatusPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({ id: 'meta1' }) }),
  )

it.each([
  ['en', 'nothing was deleted', 'Data Deletion Completed'],
  ['es', 'no se eliminó nada', 'Eliminación de Datos Completada'],
])('says nothing was matched and how to ask by email (%s)', async (locale, said, notSaid) => {
  const html = await render(locale)
  expect(html).toContain(said)
  expect(html).toContain(`mailto:${SUPPORT_EMAIL}`)
  expect(html).not.toContain(notSaid)
})
