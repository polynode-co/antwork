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
import { SEGMENTS, parseInline, plainInline } from '@/lib/changelog-shared'
import { renderChangelogEmail, renderSegmentEmail, segmentHighlights } from '@/lib/emails/changelog'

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
      // A segment's highlights must be the same changes in both languages.
      expect(es[i].items.map((x) => x.audience ?? [])).toEqual(entry.items.map((x) => x.audience ?? []))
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

  it('shows a highlight’s picture, linked to the page, and never a video tag', () => {
    const entry = {
      slug: '2026-10-26',
      date: '2026-10-26',
      title: 't',
      summary: 's',
      items: [
        {
          type: 'new' as const,
          text: 'Post to Discord.',
          audience: ['active' as const],
          media: { image: '/changelog/2026-10/new-networks.gif', video: 'https://firebasestorage.googleapis.com/v0/b/antwork-app-prd-01.firebasestorage.app/o/landing%2Fchangelog-2026-10-new-networks.mp4?alt=media', alt: 'A <demo>' },
        },
      ],
    }
    for (const email of [renderSegmentEmail([entry], '2026-10', 'active'), renderChangelogEmail([entry], '2026-10')]) {
      expect(email.html).toContain('<img src="https://antwork.io/changelog/2026-10/new-networks.gif" alt="A &lt;demo&gt;"')
      expect(email.html).toMatch(/<a href="https:\/\/antwork\.io\/changelog\?[^"]*utm_content=media"/)
      expect(email.html).not.toContain('<video')
    }
  })

  describe.each(SEGMENTS)('the %s version', (segment) => {
    it.each(months)('renders %s with one lead action and at most three highlights', (month) => {
      for (const locale of ['en', 'es']) {
        const entries = getChangelogForMonth(month, locale)
        const email = renderSegmentEmail(entries, month, segment, locale)
        expect(email.html).toContain(`utm_campaign=changelog-${month}-${segment}`)
        // A broadcast is marketing email: it must carry its own unsubscribe link.
        expect(email.html).toContain('{{ unsubscribe_url }}')
        expect(email.text).toContain('{{ unsubscribe_url }}')
        expect(email.html).not.toMatch(/\]\(|\*\*/)
        expect(email.text).not.toMatch(/\]\(|\*\*/)
        expect(segmentHighlights(entries, segment).length).toBeLessThanOrEqual(3)
        // Setup segments land in the app; the rest open the AI with the prompt typed.
        if (segment === 'no_account' || segment === 'no_ai') {
          expect(email.html).toContain('https://antwork.io/home?')
          expect(email.html).not.toContain('claude.ai/new')
        } else {
          expect(email.html).toContain('https://claude.ai/new?q=')
          expect(email.html).toContain('https://chatgpt.com/?q=')
        }
      }
    })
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
      for (const segment of SEGMENTS) {
        for (const locale of ['en', 'es']) {
          const email = renderSegmentEmail(getChangelogForMonth(month, locale), month, segment, locale)
          const base = path.join(out, `${month}.${segment}.${locale}`)
          fs.writeFileSync(`${base}.html`, email.html)
          fs.writeFileSync(`${base}.txt`, email.text)
          fs.writeFileSync(`${base}.json`, `${JSON.stringify({ subject: email.subject, preheader: email.preheader }, null, 2)}\n`)
        }
      }
      console.log(`Wrote ${month} to ${out}`)
    })
  }
})
