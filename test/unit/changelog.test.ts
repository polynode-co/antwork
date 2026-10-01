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
import { renderChangelogEmail } from '@/lib/emails/changelog'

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

  it.each(months)('renders %s in both languages', (month) => {
    for (const locale of ['en', 'es']) {
      const email = renderChangelogEmail(getChangelogForMonth(month, locale), month, locale)
      expect(email.subject).toContain('Antwork')
      expect(email.html).toContain('utm_campaign=changelog-')
      expect(email.html).not.toMatch(/\]\(|\*\*/) // no unrendered markdown
      expect(email.text).not.toMatch(/\]\(|\*\*/)
    }
  })

  it('refuses to render an empty month', () => {
    expect(() => renderChangelogEmail([], '2000-01')).toThrow()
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
