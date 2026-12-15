/**
 * The emails are the one surface nobody looks at until a user does. These
 * assert the two things a silent regression would break: that every email is
 * wrapped in the shell (a body rendered on its own arrives as unstyled markup
 * on a white page), and that a name typed by a user cannot rewrite the markup
 * around it.
 */

import { emailPanel, emailShell, emailText, escapeHtml } from '@/lib/email-layout'
import { welcomeEn, welcomeEs } from '@/lib/emails/lifecycle/welcome'
import {
  renderDataDeletionConfirmation,
  renderDataDeletionVerification,
} from '@/lib/emails/data-deletion'

/** The ground an email sits on — white, so it meets the client's own chrome. */
const GROUND = '#FFFFFF'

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
    expect(html).toContain(GROUND)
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

describe('the shell ground', () => {
  const html = emailShell({ preheader: 'p', body: emailText('b') })

  it('paints no cream anywhere', () => {
    // The card used to float on `shell` (#F0ECE3). That frame read as a border
    // the message was trapped inside, and it fought with clients that paint
    // their own background behind an email.
    expect(html).not.toContain('#F0ECE3')
  })

  it('is white, not the app\'s off-white `paper`', () => {
    // `paper` (#FDFCF9) is right on a screen showing nothing else. Butted up
    // against an inbox's white chrome it reads as a rendering fault.
    expect(html).toContain('background-color:#FFFFFF')
    expect(html).not.toContain('background-color:#FDFCF9')
  })

  it('is white, with data panels on the v2 cream', () => {
    // 2026-10-14: white ground. 2026-11-12 (Emails v2): data panels sit on
    // #FAF8F3 with a hairline, as the designs set them; nothing else is tinted.
    const html = emailShell({ preheader: 'p', body: emailPanel('x') })
    expect(html).not.toContain('#FAF7F1')
    expect(html).toContain('background-color:#FAF8F3;border:1px')
  })

  it('opens a notice with the black band and the white logo, and a note from Iker with neither', () => {
    expect(emailShell({ preheader: 'p', body: 'b' })).toContain('https://antwork.io/email/logo-white.png')
    expect(emailShell({ preheader: 'p', body: 'b', kind: 'personal' })).not.toContain('logo-white.png')
  })

  it('is one continuous ground, not an outlined card', () => {
    // The banner on top and the hairline rule above the footer are what give
    // the layout structure. An outline around the whole thing on the same
    // ground is just a stray rectangle.
    expect(html).not.toContain(`border:1px solid #E5E2DC;\">`)
    expect(html).toContain('https://antwork.io/email/logo-white.png')
    expect(html).toContain('border-top:1px solid #E5E2DC')
  })

  it('is fluid up to 640 wide — past ~700 it stops fitting a preview pane, and a fixed 640 is shrunk to fit a phone', () => {
    expect(html).toContain('width:100%;max-width:640px;')
    expect(html).not.toMatch(/[^-]width:640px/)
    // Outlook ignores max-width, so it gets the fixed width in a conditional table.
    expect(html).toContain('<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="640">')
    expect(html).not.toContain('width:600px')
  })
})

describe('every email is a complete document in the brand shell', () => {
  const cases: Array<[string, string]> = [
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
  ]

  it.each(cases)('%s', (_name, html) => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain(GROUND)
    expect(html).toContain('https://antwork.io/email/logo-white.png')
  })
})

describe('user-supplied values reach the markup escaped', () => {
  it('a display name cannot open a tag', () => {
    // The welcome email no longer interpolates a name at render time — PostHog
    // does it per send from a Liquid tag — so the escaping surface that used to
    // matter here is the shell's own, covered above.
    // Since 2026-10-14 the greeting reads `name`, falling back to `displayName`,
    // and drops the name entirely when neither is set (no "there" / "amigo").
    expect(welcomeEn.html).toContain(
      "{% assign first_name = person.properties.name | default: person.properties.displayName | split: ' ' | first %}"
    )
    expect(welcomeEn.html).not.toMatch(/default: '(there|amigo)'/)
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

describe('the signature', () => {
  /**
   * The photo is a 1:1 circle PNG with transparent corners, so it stays round in
   * clients that ignore border-radius (Outlook) and no client can squash it.
   * `profile.jpg` (7952x4472) must never come back: no mail client crops for you.
   */
  it('uses the round avatar at a square size', () => {
    const html = welcomeEn.html
    expect(html).toContain('https://antwork.io/iker-avatar.png')
    expect(html).not.toContain('profile.jpg"')

    const img = html.match(/<img[^>]*iker-avatar\.png[^>]*>/)?.[0] ?? ''
    expect(img).toContain('width="48"')
    expect(img).toContain('height="48"')
  })

  it('signs with name, role and a link to antwork.io, in the email\'s language', () => {
    expect(welcomeEn.html).toContain('Iker González')
    expect(welcomeEn.html).toMatch(/Founder @ <a href="https:\/\/antwork\.io[^"]*"[^>]*>antwork<\/a>/)
    // Tagged with the email's campaign, so a click on the signature is attributed.
    expect(welcomeEn.html).toContain('href="https://antwork.io?utm_source=antwork&amp;utm_medium=email&amp;utm_campaign=welcome&amp;utm_content=home"')
    expect(welcomeEs.html).toContain('Fundador @ <a')
    expect(welcomeEs.html).not.toContain('Founder @')
    // No logo in the sign-off any more (2026-10-14); the header keeps the mark.
    const signoff = welcomeEn.html.slice(welcomeEn.html.indexOf('iker-avatar.png'))
    expect(signoff).not.toContain('icon-192.png')
  })

  it('ends the plain-text part with the same sign-off, then only the unsubscribe line', () => {
    const profiles =
      'LinkedIn: https://www.linkedin.com/in/ikgonzal\nX: https://x.com/ikerbuilds\nGitHub: https://github.com/iker-gonzalez'
    expect(welcomeEn.text.trimEnd().endsWith(`Iker González\nFounder @ antwork (https://antwork.io)\n${profiles}\n\nUnsubscribe: {{ unsubscribe_url }}`)).toBe(true)
    expect(welcomeEs.text.trimEnd().endsWith(`Iker González\nFundador @ antwork (https://antwork.io)\n${profiles}\n\nDarse de baja: {{ unsubscribe_url }}`)).toBe(true)
  })

  it('links LinkedIn, X and GitHub with the real marks, in one gray', () => {
    for (const [href, icon] of [
      ['https://www.linkedin.com/in/ikgonzal', 'linkedin'],
      ['https://x.com/ikerbuilds', 'x'],
      ['https://github.com/iker-gonzalez', 'github'],
    ]) {
      expect(welcomeEn.html).toContain(`href="${href}"`)
      expect(welcomeEn.html).toContain(`https://antwork.io/email/social/${icon}.png`)
    }
  })
})

describe('the welcome email', () => {
  it('keeps its subject per locale', () => {
    expect(welcomeEn.subject).toBe('welcome to antwork')
    expect(welcomeEs.subject).toBe('bienvenido a antwork')
  })

  it('tags the client links so a click is not filed as direct traffic', () => {
    // Mail clients strip the referrer, so an untagged click is indistinguishable
    // from someone typing the URL, and lands with no utm_source at all.
    expect(welcomeEn.html).toContain(
      'https://antwork.io/automate/cursor?utm_source=antwork&amp;utm_medium=email&amp;utm_campaign=welcome&amp;utm_content=cursor'
    )
    // `&` raw in an href is invalid HTML; the shell's escaper is what fixes it.
    expect(welcomeEn.html).not.toContain('utm_source=antwork&utm_medium')
  })

  it('carries the client slug so the links say which AI tool people reach for', () => {
    for (const slug of ['claude-code', 'chatgpt', 'openclaw']) {
      expect(welcomeEn.html).toContain(`utm_content=${slug}`)
    }
  })

  it('points the Spanish client links at the /es prefix', () => {
    expect(welcomeEs.html).toContain('https://antwork.io/es/automate/cursor?utm_source=')
    expect(welcomeEn.html).toContain('https://antwork.io/automate/cursor?utm_source=')
  })

  it('drops the "connect your AI" step for an account that arrived through MCP', () => {
    // The web reader gets two numbered steps; someone who connected an AI
    // client on the way in gets only the accounts list, unnumbered.
    expect(welcomeEn.html).toContain("{% if person.properties.signup_surface == 'mcp' %}")
    expect(welcomeEn.html).toContain('2. Connect your AI')
    expect(welcomeEs.html).toContain('2. Conecta tu IA')
  })

  it('hides the "connect your AI" links from someone who already connected one', () => {
    for (const email of [welcomeEn, welcomeEs]) {
      const unless = email.html.indexOf(
        "{% unless person.properties.signup_surface == 'mcp' %}"
      )
      const links = email.html.indexOf('/automate/cursor')
      const endunless = email.html.indexOf('{% endunless %}')
      expect(unless).toBeGreaterThan(-1)
      expect(links).toBeGreaterThan(unless)
      expect(endunless).toBeGreaterThan(links)
    }
  })
})

describe('the deletion verification email', () => {
  it('ships a text alternative carrying the link, for clients that strip HTML', () => {
    const { text } = renderDataDeletionVerification('Iker', 'https://antwork.io/verify?t=1')
    expect(text).toContain('https://antwork.io/verify?t=1')
    expect(text).not.toContain('<')
  })
})
