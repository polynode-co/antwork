/**
 * The rules that keep every email readable on a phone, checked on the shared
 * blocks and on every email the repo renders:
 *
 * - one column at every width: nothing sits side by side, because a 375px
 *   screen gave each half about 130px and set one word per line;
 * - one button per message path, full width, never a second button beside it;
 * - hero pictures carry a content hash, so a redrawn picture reaches inboxes
 *   whose mail proxy cached the old one;
 * - Liquid tags reach PostHog unescaped, or PostHog cannot parse them.
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { HERO_VERSIONS, emailButton, emailButtonPair, emailButtonSecondary, emailHero } from '@/lib/email-layout'
import { emailButtonWith, emailCells, emailColumns, emailStats } from '@/lib/emails/parts'
import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { unescapeLiquid } from '@/lib/emails/lifecycle/shell'
import { proTrialEnding } from '@/lib/emails/lifecycle/pro-trial-ending'

const HEROES = join(process.cwd(), 'public/email/heroes')

describe('one column at every width', () => {
  it('stacks two blocks instead of setting them side by side', () => {
    const html = emailColumns('<p>left</p>', '<p>right</p>')
    expect(html).not.toMatch(/width="50%"/)
    expect(html.indexOf('left')).toBeLessThan(html.indexOf('right'))
    // Each block in its own row.
    expect(html.match(/<tr>/g)).toHaveLength(2)
  })

  it('stacks short cells too', () => {
    expect(emailCells(['a', 'b', 'c']).match(/<tr>/g)).toHaveLength(3)
  })

  it('puts the line that goes with a button under it, not beside it', () => {
    const html = emailButtonWith(emailButton('https://antwork.io/x', 'Go'), 'or this')
    expect(html).not.toContain('padding-right:16px')
    expect(html.indexOf('Go')).toBeLessThan(html.indexOf('or this'))
    expect(html).toContain('text-align:center')
  })

  it('sets figures without a box around each', () => {
    const html = emailStats([{ value: '14', label: 'posts' }, { value: '5', label: 'accounts' }])
    expect(html).not.toContain('border:1px solid')
  })
})

describe('the button', () => {
  const button = emailButton('https://antwork.io/x', 'Keep Pro')

  it('fills the column, so a thumb finds it', () => {
    expect(button).toMatch(/^<table[^>]*width="100%"/)
  })

  it('is flame with white text, which passes AA and survives a dark-mode inversion', () => {
    expect(button).toContain('background-color:#C2410C')
    expect(button).toContain('color:#FFFFFF')
    expect(button).toContain('font-size:16px')
  })

  it('has no shadow or frame around it', () => {
    expect(button).not.toContain('box-shadow')
    expect(button).not.toContain('border:')
  })

  it('has no second button: the other option is a quiet text link under it', () => {
    const secondary = emailButtonSecondary('https://antwork.io/y', 'Later')
    expect(secondary).not.toContain('<table')
    expect(secondary).not.toContain('background-color')
    const pair = emailButtonPair(button, secondary)
    expect(pair.indexOf('Keep Pro')).toBeLessThan(pair.indexOf('Later'))
    expect(pair).not.toContain('padding-right:12px')
  })
})

describe('lifecycle emails', () => {
  it.each(LIFECYCLE_EMAILS.map((e) => [e.key, e] as const))('%s has no fixed-width table and nothing side by side', (_key, email) => {
    expect(email.html).not.toMatch(/style="width:640px/)
    expect(email.html).not.toMatch(/<td width="50%"/)
  })

  it.each(LIFECYCLE_EMAILS.map((e) => [e.key, e] as const))('%s hands PostHog Liquid it can parse', (_key, email) => {
    for (const field of [email.subject, email.preheader, email.html, email.text]) {
      const tags = field.match(/\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}/g) ?? []
      for (const tag of tags) expect(tag).not.toMatch(/&(amp|lt|gt|quot|#39);/)
    }
  })

  it('the trial-ending email asks for one thing: a single button on each path', () => {
    // Two branches (offer or not) times two languages, plus none for the review bonus.
    const buttons = proTrialEnding.html.match(/bgcolor="#C2410C"/g) ?? []
    const offerBlock = /trial-offer|monthly_offer_active/.test(proTrialEnding.html)
    expect(buttons.length).toBeLessThanOrEqual(offerBlock ? 6 : 4)
    expect(proTrialEnding.html).not.toContain('width="50%"')
  })
})

describe('unescapeLiquid', () => {
  it('restores quotes and comparisons inside tags only', () => {
    expect(unescapeLiquid('a &gt; b {% if n &gt; 1 %}x{% endif %} {{ id | default: &#39;pro&#39; }}')).toBe(
      "a &gt; b {% if n > 1 %}x{% endif %} {{ id | default: 'pro' }}"
    )
  })
})

describe('hero pictures', () => {
  const files = readdirSync(HEROES).filter((f) => f.endsWith('.png'))

  it('lists every file in public/email/heroes with its current hash', () => {
    const actual = Object.fromEntries(
      files.map((f) => [f.replace(/\.png$/, ''), createHash('sha256').update(readFileSync(join(HEROES, f))).digest('hex').slice(0, 8)])
    )
    // A redrawn hero fails here until HERO_VERSIONS has its new hash, which
    // gives it a new URL that no mail proxy has cached.
    expect(HERO_VERSIONS).toEqual(actual)
  })

  it('carries the hash on its URL', () => {
    expect(emailHero('trial-ending', 'x').src).toBe(`https://antwork.io/email/heroes/trial-ending.png?v=${HERO_VERSIONS['trial-ending']}`)
  })
})
