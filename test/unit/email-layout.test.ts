/**
 * The emails are the one surface nobody looks at until a user does. These
 * assert the two things a silent regression would break: that every email is
 * wrapped in the shell (a body rendered on its own arrives as unstyled markup
 * on a white page), and that a name typed by a user cannot rewrite the markup
 * around it.
 */

import { emailShell, emailText, escapeHtml } from '@/lib/email-layout'
import { renderWelcomeEmail } from '@/lib/emails/welcome'
import { renderWorkspaceInvitation } from '@/lib/emails/workspace-invitation'
import {
  renderDataDeletionConfirmation,
  renderDataDeletionNotification,
  renderDataDeletionVerification,
} from '@/lib/emails/data-deletion'

const PAPER = '#FDFCF9'

describe('escapeHtml', () => {
  it('neutralizes the characters that can close an attribute or a tag', () => {
    expect(escapeHtml(`<script>"'&`)).toBe('&lt;script&gt;&quot;&#39;&amp;')
  })

  it('renders null and undefined as nothing, not as the word', () => {
    expect(escapeHtml(null)).toBe('')
    expect(escapeHtml(undefined)).toBe('')
  })
})

describe('emailShell', () => {
  const html = emailShell({ preheader: 'Preview line', body: emailText('Body') })

  it('carries the brand ground, the wordmark and the body', () => {
    expect(html).toContain(PAPER)
    expect(html).toContain('Antwork')
    expect(html).toContain('Body')
  })

  it('hides the preheader so it previews in the inbox but not in the email', () => {
    expect(html).toMatch(/display:none;[^"]*opacity:0[^"]*">Preview line</)
  })

  it('escapes the preheader, which is the one shell input that takes data', () => {
    const withMarkup = emailShell({ preheader: '<b>x</b>', body: '' })
    expect(withMarkup).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
})

describe('every email is a complete document in the brand shell', () => {
  const cases: Array<[string, string]> = [
    ['welcome en', renderWelcomeEmail('en', 'Iker').html],
    ['welcome es', renderWelcomeEmail('es', 'Iker').html],
    [
      'workspace invitation',
      renderWorkspaceInvitation({
        invitedByName: 'Iker',
        workspaceName: 'Polynode',
        role: 'editor',
        acceptUrl: 'https://antwork.io/a',
        declineUrl: 'https://antwork.io/d',
      }),
    ],
    [
      'deletion verification',
      renderDataDeletionVerification('Iker', 'https://antwork.io/verify').html,
    ],
    [
      'deletion confirmation',
      renderDataDeletionConfirmation({
        displayName: 'Iker',
        confirmationCode: 'DEL-1',
        deletedAccountsCount: 1,
        deletedPlatforms: ['linkedin'],
        statusUrl: 'https://antwork.io/s',
      }),
    ],
    [
      'deletion notification',
      renderDataDeletionNotification({
        requestorEmail: 'a@example.com',
        userId: null,
        confirmationCode: 'DEL-1',
        accounts: [
          { platform: 'linkedin', accountName: 'A', accountHandle: 'a', accountId: 'acc-1' },
        ],
      }),
    ],
  ]

  it.each(cases)('%s', (_name, html) => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain(PAPER)
    expect(html).toContain('https://antwork.io/icon-192.png')
  })
})

describe('user-supplied values reach the markup escaped', () => {
  it('a workspace name cannot open a tag', () => {
    const html = renderWorkspaceInvitation({
      invitedByName: '<img src=x>',
      workspaceName: '"><b>Ops</b>',
      role: 'editor',
      acceptUrl: 'https://antwork.io/a',
      declineUrl: 'https://antwork.io/d',
    })
    expect(html).not.toContain('<img src=x>')
    expect(html).not.toContain('<b>Ops</b>')
    expect(html).toContain('&lt;b&gt;Ops&lt;/b&gt;')
  })

  it('a display name cannot open a tag', () => {
    expect(renderWelcomeEmail('en', '<b>x</b>').html).toContain('&lt;b&gt;x&lt;/b&gt;')
  })
})

describe('platform names', () => {
  it('uses the display name rather than a capitalized slug', () => {
    const html = renderDataDeletionConfirmation({
      displayName: 'Iker',
      confirmationCode: 'DEL-1',
      deletedAccountsCount: 2,
      deletedPlatforms: ['linkedin', 'tiktok'],
      statusUrl: 'https://antwork.io/s',
    })
    expect(html).toContain('LinkedIn, TikTok')
  })
})

describe('the signature avatar', () => {
  /**
   * `profile.jpg` is 7952x4472. Rendering it at 40x40 squashed the face in
   * every email that carried a sign-off, and no mail client crops for you.
   */
  it('declares the portrait source at its own ratio, not a forced square', () => {
    const html = renderWelcomeEmail('en', 'Iker').html
    expect(html).toContain('profile-croped.jpg')
    expect(html).not.toContain('profile.jpg"')

    const img = html.match(/<img[^>]*profile-croped\.jpg[^>]*>/)?.[0] ?? ''
    const width = Number(img.match(/width="(\d+)"/)?.[1])
    const height = Number(img.match(/height="(\d+)"/)?.[1])
    // The source is 2344x2776. Rounded to whole pixels at this size, 34x40 is
    // the closest the ratio gets; what matters is that it is not 1:1.
    expect(width).not.toBe(height)
    expect(width / height).toBeCloseTo(2344 / 2776, 1)
  })
})

describe('the welcome email', () => {
  it('keeps its subject per locale', () => {
    expect(renderWelcomeEmail('en', 'Iker').subject).toBe('welcome to antwork')
    expect(renderWelcomeEmail('es', 'Iker').subject).toBe('bienvenido a antwork')
  })

  it('points the Spanish client links at the /es prefix', () => {
    expect(renderWelcomeEmail('es', 'Iker').html).toContain('https://antwork.io/es/automate/cursor')
    expect(renderWelcomeEmail('en', 'Iker').html).toContain('https://antwork.io/automate/cursor')
  })
})

describe('the deletion verification email', () => {
  it('ships a text alternative carrying the link, for clients that strip HTML', () => {
    const { text } = renderDataDeletionVerification('Iker', 'https://antwork.io/verify?t=1')
    expect(text).toContain('https://antwork.io/verify?t=1')
    expect(text).not.toContain('<')
  })
})
