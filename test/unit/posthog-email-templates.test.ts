/**
 * The lifecycle emails in `src/lib/emails/lifecycle/` are the source; PostHog is
 * a copy of them. This test is what keeps the two honest, in the one place a
 * check can be free and offline: it renders the modules and compares them to the
 * committed artifact that `scripts/sync-posthog-email-templates.mjs` pushes.
 *
 * Regenerate with `npm run posthog-emails:generate`.
 *
 * It cannot tell you whether PostHog itself has drifted — that needs the network
 * and a personal API key, so it is the script's `--check`, run by hand.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { SENDER_NAMES } from '@/lib/emails/lifecycle/types'

const ARTIFACT = join(process.cwd(), 'config/posthog/email-templates.json')

function render(): string {
  const payload = {
    note:
      'GENERATED FILE — do not edit. Source: src/lib/emails/lifecycle/. ' +
      'Regenerate with `npm run posthog-emails:generate`; push with ' +
      '`node scripts/sync-posthog-email-templates.mjs --check`.',
    templates: LIFECYCLE_EMAILS.map((email) => ({
      key: email.key,
      name: email.name,
      target: email.target,
      subject: email.subject,
      preheader: email.preheader,
      html: email.html,
      text: email.text,
      fromName: SENDER_NAMES[email.sender],
      ...(email.workflow ? { workflow: email.workflow } : {}),
      ...(email.graph ? { graph: email.graph } : {}),
    })),
  }
  return `${JSON.stringify(payload, null, 2)}\n`
}

describe('the PostHog lifecycle email artifact', () => {
  const rendered = render()

  it('matches what the lifecycle modules render', () => {
    if (process.env.UPDATE_POSTHOG_EMAIL_TEMPLATES === '1') {
      mkdirSync(dirname(ARTIFACT), { recursive: true })
      writeFileSync(ARTIFACT, rendered)
      return
    }

    let committed: string
    try {
      committed = readFileSync(ARTIFACT, 'utf8')
    } catch {
      throw new Error(
        `${ARTIFACT} is missing. Run \`npm run posthog-emails:generate\`.`
      )
    }

    // Compared as parsed objects so the failure names the field that moved
    // rather than printing two 40KB strings at each other.
    expect(JSON.parse(committed)).toEqual(JSON.parse(rendered))
  })
})

describe('every lifecycle email', () => {
  it.each(LIFECYCLE_EMAILS.map((e) => [e.key, e] as const))(
    '%s is a fragment, not a document',
    (_key, email) => {
      // Unlayer supplies the document. A second one inside its html block would
      // be `<!DOCTYPE>` in the middle of a page, which is the failure mode the
      // emailShell / emailBodyShell split exists to prevent.
      expect(email.html).not.toContain('<!DOCTYPE')
      expect(email.html).not.toContain('<html')
      expect(email.html).not.toContain('<body')
    }
  )

  it.each(LIFECYCLE_EMAILS.map((e) => [e.key, e] as const))(
    '%s carries the brand shell',
    (_key, email) => {
      // Two voices (Emails v2, 2026-11-12): a note from Iker has no band and
      // signs off with his photo; a notice from Antwork or billing opens with
      // the black band and the white logo, and is not signed.
      if (email.sender === 'iker') {
        expect(email.html).not.toContain('https://antwork.io/email/logo-white.png')
        expect(email.html).toContain('https://antwork.io/iker-avatar.png')
      } else {
        expect(email.html).toContain('https://antwork.io/email/logo-white.png')
      }
    }
  )

  it.each(LIFECYCLE_EMAILS.map((e) => [e.key, e] as const))(
    '%s dates its footer with Liquid, not a build-time year',
    (_key, email) => {
      // A literal year would be wrong from 1 January until someone pushed again,
      // and would report drift on a day nobody changed anything.
      expect(email.html).toContain('{{ "now" | date: "%Y" }}')
      expect(email.html).not.toMatch(/© 20\d\d Antwork/)
    }
  )

  it.each(LIFECYCLE_EMAILS.map((e) => [e.key, e] as const))(
    '%s ships a plain-text alternative that is not markup',
    (_key, email) => {
      expect(email.text.length).toBeGreaterThan(0)
      expect(email.text).not.toContain('<p')
      expect(email.text).not.toContain('<table')
    }
  )

  it('has a unique key per email', () => {
    const keys = LIFECYCLE_EMAILS.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
