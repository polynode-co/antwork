/**
 * The changelog is content, so this is where its mistakes get caught: a
 * malformed entry, a Spanish file that fell behind the English one, a link to
 * a page that does not exist. The last changelog was wrong and nothing noticed;
 * this is the noticing.
 *
 * It also writes the monthly email. `npm run changelog:email` runs this file
 * with CHANGELOG_EMAIL_OUT=1 and drops the rendered message in
 * `.tmp/changelog-email/`. Set CHANGELOG_EMAIL_MONTH=YYYY-MM for a month other
 * than the newest.
 */
import fs from 'node:fs'
import path from 'node:path'
import { getChangelog, getChangelogForMonth } from '@/lib/changelog'
import { parseInline, plainInline } from '@/lib/changelog-shared'
import { MAX_FEATURED, featuredItems, renderChangelogEmail } from '@/lib/emails/changelog'

const PUBLIC_PAGES = path.join(process.cwd(), 'src/app/[locale]/(public)')

/**
 * Whether a route resolves to a page, walking dynamic segments (`[client]`)
 * where no literal folder matches. It cannot tell whether `[client]` accepts
 * the value, only that a page is there to ask.
 */
function pageExists(href: string): boolean {
  const clean = href.split(/[?#]/)[0].replace(/^\/es(?=\/|$)/, '')
  let dir = PUBLIC_PAGES
  for (const segment of clean.split('/').filter(Boolean)) {
    const literal = path.join(dir, segment)
    if (fs.existsSync(literal)) {
      dir = literal
      continue
    }
    const dynamic = fs.readdirSync(dir).find((d) => /^\[[^.\]]+\]$/.test(d))
    if (!dynamic) return false
    dir = path.join(dir, dynamic)
  }
  return fs.existsSync(path.join(dir, 'page.tsx'))
}

describe('changelog entries', () => {
  const en = getChangelog('en')
  const es = getChangelog('es')

  it('parses every file', () => {
    expect(en.length).toBeGreaterThan(0)
  })

  it('ships every entry in both languages, item for item', () => {
    expect(es.map((e) => e.slug)).toEqual(en.map((e) => e.slug))
    en.forEach((entry, i) => {
      expect(es[i].items.map((x) => x.type)).toEqual(entry.items.map((x) => x.type))
      // The email features the same changes in both languages.
      expect(es[i].items.map((x) => Boolean(x.featured))).toEqual(entry.items.map((x) => Boolean(x.featured)))
      // Same picture in both; only the alt text is translated.
      const files = (items: typeof entry.items) => items.map((x) => (x.media ? [x.media.image, x.media.video ?? null] : null))
      expect(files(es[i].items)).toEqual(files(entry.items))
      expect(es[i].through).toEqual(entry.through)
    })
  })

  it('marks the newest entry with the commit it covers through', () => {
    // scripts/changelog-candidates.mjs starts from the newest `through:`.
    expect(en[0].through).toMatch(/^[0-9a-f]{7,40}$/)
  })

  it('links only to pages that exist, in the entry’s own language', () => {
    for (const [locale, entries] of [['en', en], ['es', es]] as const) {
      for (const entry of entries) {
        for (const item of entry.items) {
          for (const seg of parseInline(item.text)) {
            if (seg.kind !== 'link' || !seg.href.startsWith('/')) continue
            expect({ entry: `${locale}/${entry.slug}`, href: seg.href, exists: pageExists(seg.href) }).toEqual({
              entry: `${locale}/${entry.slug}`,
              href: seg.href,
              exists: true,
            })
            expect(seg.href.startsWith('/es/') || seg.href === '/es').toBe(locale === 'es')
          }
        }
      }
    }
  })
})

describe('parseInline', () => {
  it('splits bold, code and links', () => {
    expect(parseInline('Use **this**, `that` and [the docs](/docs).')).toEqual([
      { kind: 'text', value: 'Use ' },
      { kind: 'bold', value: 'this' },
      { kind: 'text', value: ', ' },
      { kind: 'code', value: 'that' },
      { kind: 'text', value: ' and ' },
      { kind: 'link', value: 'the docs', href: '/docs' },
      { kind: 'text', value: '.' },
    ])
  })

  it('keeps the URL in plain text', () => {
    expect(plainInline('See [the docs](/docs).', (h) => `https://antwork.io${h}`)).toBe(
      'See the docs (https://antwork.io/docs).'
    )
  })
})

describe('the monthly changelog email', () => {
  const months = [...new Set(getChangelog('en').map((e) => e.date.slice(0, 7)))]
  // Months before 2026-10 went out as the older segmented email and feature nothing.
  const featuredMonths = months.filter((m) => featuredItems(getChangelogForMonth(m, 'en')).length > 0)

  it('puts items with a featuredOrder first, by it, then the rest in entry order', () => {
    const item = (featured: string, featuredOrder?: number) => ({ type: 'new' as const, text: featured, featured, ...(featuredOrder ? { featuredOrder } : {}) })
    const entries = [
      { slug: 'b', date: '2026-01-20', title: 'b', summary: 'b', items: [item('newer'), item('third', 3)] },
      { slug: 'a', date: '2026-01-10', title: 'a', summary: 'a', items: [item('first', 1), { type: 'fixed' as const, text: 'x' }, item('older')] },
    ]
    expect(featuredItems(entries).map((i) => i.featured)).toEqual(['first', 'third', 'newer', 'older'])
  })

  it('has a featured month to send', () => {
    expect(featuredMonths).toContain(months[0])
  })

  it.each(featuredMonths)('renders %s in both languages, one email for everyone', (month) => {
    for (const locale of ['en', 'es']) {
      const entries = getChangelogForMonth(month, locale)
      const email = renderChangelogEmail(entries, month, locale)
      expect(featuredItems(entries).length).toBeLessThanOrEqual(MAX_FEATURED)
      // The email shows proof, not claims: every featured change has its picture.
      for (const item of featuredItems(entries)) expect({ featured: item.featured, media: Boolean(item.media) }).toEqual({ featured: item.featured, media: true })
      expect(email.subject).toContain('Antwork')
      for (const item of featuredItems(entries).slice(0, 2)) expect(email.subject).toContain(item.featured)
      expect(email.html).toContain(`utm_campaign=changelog-${month}`)
      // A broadcast is marketing email: it must carry its own unsubscribe link.
      expect(email.html).toContain('{{ unsubscribe_url }}')
      expect(email.text).toContain('{{ unsubscribe_url }}')
      expect(email.html).not.toMatch(/\]\(|\*\*/) // no unrendered markdown
      expect(email.text).not.toMatch(/\]\(|\*\*/)
      // Informing, not activating: no setup prompts.
      expect(email.html).not.toContain('claude.ai/new')
    }
  })

  it('refuses a month with nothing featured, or too much', () => {
    expect(() => renderChangelogEmail([], '2000-01')).toThrow()
    const item = { type: 'new' as const, text: 'x', featured: 'x' }
    const entry = { slug: '2000-01-01', date: '2000-01-01', title: 't', summary: 's', items: Array(MAX_FEATURED + 1).fill(item) }
    expect(() => renderChangelogEmail([entry], '2000-01')).toThrow(/at most/)
  })

  it('lists the featured names in the subject, with Spanish "e" before an i sound', () => {
    const items = ['3 new networks', 'Zapier', 'team invites'].map((featured) => ({ type: 'new' as const, text: 'x', featured }))
    const entry = { slug: '2026-10-26', date: '2026-10-26', title: 't', summary: 's', items }
    expect(renderChangelogEmail([entry], '2026-10').subject).toBe('New in Antwork: 3 new networks, Zapier and team invites')
    const es = { ...entry, items: ['Zapier', 'invitaciones de equipo'].map((featured) => ({ type: 'new' as const, text: 'x', featured })) }
    expect(renderChangelogEmail([es], '2026-10', 'es').subject).toBe('Novedades de Antwork: Zapier e invitaciones de equipo')
    const many = { ...entry, items: ['a', 'b', 'c', 'd'].map((featured) => ({ type: 'new' as const, text: 'x', featured })) }
    expect(renderChangelogEmail([many], '2026-10').subject).toBe('New in Antwork: a, b and more')
    expect(renderChangelogEmail([many], '2026-10', 'es').subject).toBe('Novedades de Antwork: a, b y más')
  })

  it('shows a featured item’s picture, linked to the page, and never a video tag', () => {
    const entry = {
      slug: '2026-10-26',
      date: '2026-10-26',
      title: 't',
      summary: 's',
      items: [
        {
          type: 'new' as const,
          text: 'Post to Discord.',
          featured: '3 new networks',
          media: { image: '/changelog/2026-10/new-networks.gif', video: 'https://firebasestorage.googleapis.com/v0/b/antwork-app-prd-01.firebasestorage.app/o/landing%2Fchangelog-2026-10-new-networks.mp4?alt=media', alt: 'A <demo>' },
        },
        { type: 'fixed' as const, text: 'Not featured, so not in the email.' },
      ],
    }
    const email = renderChangelogEmail([entry], '2026-10')
    expect(email.html).toContain('<img src="https://antwork.io/changelog/2026-10/new-networks.gif" alt="A &lt;demo&gt;"')
    expect(email.html).toMatch(/<a href="https:\/\/antwork\.io\/changelog\?[^"]*utm_content=media"/)
    expect(email.html).not.toContain('<video')
    expect(email.html).not.toContain('Not featured')
  })

  it('opens on a month’s drawn cover when an entry has one, and on the markup masthead otherwise', () => {
    const entry = {
      slug: '2026-10-26',
      date: '2026-10-26',
      title: 't',
      summary: 's',
      items: [{ type: 'new' as const, text: 'Post to Discord.', featured: 'discord' }],
    }
    const plain = renderChangelogEmail([entry], '2026-10')
    expect(plain.html).toContain('The Antwork monthly · October 2026')

    const withCover = renderChangelogEmail([{ ...entry, cover: { image: '/changelog/2026-10/cover.png', alt: 'October <cover>' } }], '2026-10')
    expect(withCover.html).toContain('<img src="https://antwork.io/changelog/2026-10/cover.png" alt="October &lt;cover&gt;"')
    expect(withCover.html).toMatch(/<a href="https:\/\/antwork\.io\/changelog\?[^"]*utm_content=cover"/)
    expect(withCover.html).not.toContain('The Antwork monthly')
  })

  if (process.env.CHANGELOG_EMAIL_OUT) {
    it('writes the email to .tmp/changelog-email/', () => {
      const month = process.env.CHANGELOG_EMAIL_MONTH || months[0]
      const out = path.join(process.cwd(), '.tmp/changelog-email')
      fs.mkdirSync(out, { recursive: true })
      for (const locale of ['en', 'es']) {
        const email = renderChangelogEmail(getChangelogForMonth(month, locale), month, locale)
        fs.writeFileSync(path.join(out, `${month}.${locale}.html`), email.html)
        fs.writeFileSync(path.join(out, `${month}.${locale}.txt`), email.text)
        fs.writeFileSync(
          path.join(out, `${month}.${locale}.json`),
          `${JSON.stringify({ subject: email.subject, preheader: email.preheader }, null, 2)}\n`
        )
      }
      console.log(`Wrote ${month} to ${out}`)
    })
  }
})
