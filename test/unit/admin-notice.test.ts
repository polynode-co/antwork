/**
 * The heads-ups to Iker are `admin_notice` events that a PostHog workflow
 * emails. Person-less, on one fixed id, with every line value a string.
 */
import { sendAdminNotice } from '@/lib/admin-notice'
import { captureServer } from '@/lib/server-analytics'
import { adminNotice } from '@/lib/emails/lifecycle/admin-notice'

jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

const env = process.env.NEXT_PUBLIC_ENV
afterEach(() => {
  process.env.NEXT_PUBLIC_ENV = env
  jest.clearAllMocks()
})

it('captures one person-less admin_notice with string lines', async () => {
  process.env.NEXT_PUBLIC_ENV = 'prd'
  await sendAdminNotice({ kind: 'new_user', subject: 'New user', lines: [['Name', ''], ['Accounts', 3], ['Email', 'a@b.co']] })
  expect(captureServer).toHaveBeenCalledWith('antwork-admin-notices', 'admin_notice', {
    kind: 'new_user',
    subject: 'New user',
    lines: [
      { label: 'Name', value: '—' },
      { label: 'Accounts', value: '3' },
      { label: 'Email', value: 'a@b.co' },
    ],
    $process_person_profile: false,
  })
})

it('names the environment outside prd', async () => {
  process.env.NEXT_PUBLIC_ENV = 'dev'
  await sendAdminNotice({ kind: 'signup_held', subject: 'Held', lines: [] })
  expect((captureServer as jest.Mock).mock.calls[0][2].subject).toBe('Held (dev)')
})

it("leaves escaping to PostHog's renderer, so text is escaped once", () => {
  // PostHog escapes every Liquid output; an extra `| escape` showed an
  // apostrophe as &#39; in the inbox (2026-11-06).
  expect(adminNotice.html).toContain('{{ line.value }}')
  expect(adminNotice.html).toContain('{{ event.properties.body }}')
  expect(adminNotice.html).not.toContain('| escape')
})
