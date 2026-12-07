import React from 'react'
import { Link } from '@/i18n/routing'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { DocsToc } from '@/components/docs/docs-toc'
import { CopyPageMarkdown } from '@/components/docs/copy-page-markdown'
import { raisedButtonClass, raisedCardClass } from '@/components/ui/raised-button'
import { EndpointBar, P } from '@/components/docs/docs-primitives'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsNeighbours, docsSectionOf, type DocsMethod } from '@/lib/docs-surfaces'
import { cn } from '@/lib/utils'

export interface DocsSection {
  id: string
  title: string
  content: React.ReactNode
  /** Right-aligned mono note on the section head — a count, a scope. */
  headMeta?: string
  /** Mono note beside this entry in the rail — "22 tools", "4 scopes". */
  tocMeta?: string
  /** Optional nested entries in the rail. Each id must exist inside `content`. */
  subItems?: { id: string; title: string }[]
}

export interface DocsCrossLink {
  href: string
  label: string
}

/** One `LABEL value` pill under the lede. `dot` marks a live signal. */
export interface DocsMetaChip {
  label: string
  value: string
  dot?: boolean
}

type Crumb = string | { label: string; href: string }

interface DocsPageLayoutProps {
  /**
   * This page's URL and locale. With them the layout builds the breadcrumb
   * (Docs › section › page) and the previous/next pair itself, from
   * `docs-surfaces.ts`, so a page cannot get either out of step with the
   * sidebar.
   */
  href?: string
  locale?: string
  title: string
  subtitle: string
  /** Overrides the computed trail. The last entry is the current page. */
  breadcrumb?: Crumb[]
  metaChips?: DocsMetaChip[]
  /** The one string a reader comes to copy — a server URL — as a bar under the lede. */
  heroUrl?: { value: string; copyLabel?: string; copiedLabel?: string }
  /** The endpoint an API page documents. */
  endpoint?: { method: DocsMethod; url: string; scopes?: string }
  heroCta?: { href: string; label: string }
  sections: DocsSection[]
  /** Show the contact section. Off by default. */
  showContact?: boolean
  contactEmail: string
  contactFormLabel?: string
  contactTitle?: string
  contactSubtitle?: string
  contactLocation?: string
  contactSectionLabel?: string
  tocHeaderLabel?: string
  /** @deprecated "Something look wrong?" lives at the foot of the sidebar now, on every page. */
  tocHelp?: { title: string; body: string }
  crossLinks?: DocsCrossLink[]
  /** Overrides the computed previous/next pair. */
  neighbours?: {
    prev: { href: string; label: string } | null
    next: { href: string; label: string } | null
  }
  neighbourLabels?: { prev: string; next: string }
  /** @deprecated The eyebrow is gone from the design; ignored. */
  eyebrow?: string
  /** @deprecated Ignored. */
  lastUpdated?: string
  /** @deprecated Ignored. */
  lastUpdatedLabel?: string
}

/**
 * A documentation page: breadcrumb, title with "Copy page as Markdown", lede,
 * the endpoint or URL the page is about, then plain H2 sections, the
 * previous/next pair, and "On this page" on the right.
 *
 * The numbered section heads under an ink rule are gone. Numbering a page's
 * sections told the reader nothing the order did not, and split into one page
 * per endpoint most pages have two or three.
 *
 * `data-docs-article` marks what "Copy page as Markdown" reads.
 */
export function DocsPageLayout({
  href,
  locale = 'en',
  title,
  subtitle,
  breadcrumb,
  metaChips,
  heroUrl,
  endpoint,
  heroCta,
  sections,
  showContact = false,
  contactEmail,
  contactFormLabel = 'Send a message',
  contactTitle = 'Contact',
  contactSubtitle = 'Questions, integration help, or bugs? Reach out.',
  contactLocation = 'Antwork · Spain · EU',
  contactSectionLabel = 'Contact',
  tocHeaderLabel,
  crossLinks,
  neighbours,
  neighbourLabels,
}: DocsPageLayoutProps) {
  const t = createTranslator(getMessages(locale), 'docsChrome')
  const help = createTranslator(getMessages(locale), 'docsChrome.help')

  const trail: Crumb[] =
    breadcrumb ??
    [
      { label: t('docsCrumb'), href: '/docs' },
      ...(href && href !== '/docs' ? [docsSectionOf(locale, href)].filter((s): s is string => Boolean(s)) : []),
      title,
    ]
  const pair = neighbours ?? (href ? docsNeighbours(locale, href) : undefined)
  const pairLabels = neighbourLabels ?? { prev: t('prev'), next: t('next') }
  const allTocRows = sections.length + (showContact ? 1 : 0)

  return (
    <div className="flex gap-10 xl:gap-12">
      <article data-docs-article className="flex-1 min-w-0 max-w-[880px] flex flex-col gap-[26px] pt-9 md:pt-11 pb-16 md:pb-[72px]">
        <nav aria-label={t('breadcrumbLabel')} data-md-skip className="flex flex-wrap items-center gap-2">
          {trail.map((crumb, i) => {
            const label = typeof crumb === 'string' ? crumb : crumb.label
            const link = typeof crumb === 'string' ? null : crumb.href
            const last = i === trail.length - 1
            const cls = cn('font-sans text-[13px] whitespace-nowrap', last ? 'font-semibold text-ink' : 'text-ink-muted')
            return (
              <React.Fragment key={`${label}-${i}`}>
                {i > 0 && <ChevronRight aria-hidden="true" className="w-3 h-3 text-[#8C857D]" strokeWidth={2} />}
                {link ? (
                  <Link href={link} className={cn(cls, 'hover:text-ink transition-colors')}>
                    {label}
                  </Link>
                ) : (
                  <span className={cls} aria-current={last ? 'page' : undefined}>
                    {label}
                  </span>
                )}
              </React.Fragment>
            )
          })}
        </nav>

        <div data-md-skip className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h1 className="font-ibm-plex text-[32px] md:text-[40px] font-bold leading-[1.1] tracking-[-0.6px] text-ink text-balance">
            {title}
          </h1>
          <CopyPageMarkdown title={title} />
        </div>

        <p className="font-sans text-[16px] md:text-[17px] leading-[28px] text-ink-soft">{subtitle}</p>

        {metaChips && metaChips.length > 0 && (
          <div data-md-skip className="flex flex-wrap items-center gap-2">
            {metaChips.map((chip) => (
              <span
                key={chip.label}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-band border border-[#D8D3C9] rounded-[3px]"
              >
                {chip.dot && <span aria-hidden="true" className="w-1.5 h-1.5 shrink-0 rounded-full bg-flame" />}
                <span className="font-mono text-[9.5px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
                  {chip.label}
                </span>
                <span className="font-mono text-[11.5px] text-ink whitespace-nowrap">{chip.value}</span>
              </span>
            ))}
          </div>
        )}

        {endpoint && (
          <EndpointBar method={endpoint.method} url={endpoint.url} scopes={endpoint.scopes} scopeLabel={t('scope')} />
        )}
        {heroUrl && !endpoint && <EndpointBar url={heroUrl.value} />}
        {heroCta && (
          <a href={heroCta.href} data-md-skip className={raisedButtonClass('primary', 'md', 'self-start')}>
            {heroCta.label}
            <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
          </a>
        )}

        {sections.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-24 lg:scroll-mt-[140px] flex flex-col gap-[18px] pt-2">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h2 className="flex-1 min-w-0 font-ibm-plex text-[22px] md:text-[24px] font-bold leading-tight text-ink">
                {section.title}
              </h2>
              {/* No `whitespace-nowrap`: the limits page's per-plan caption is
                  wider than a phone and panned the page (#3261). flex-wrap
                  still moves a short caption to its own line before it wraps. */}
              {section.headMeta && (
                <span data-md-skip className="font-mono text-[10px] tracking-[0.11em] uppercase text-[#8C857D]">
                  {section.headMeta}
                </span>
              )}
            </div>
            {section.content}
          </section>
        ))}

        {showContact && (
          <section id="contact" data-md-skip className="scroll-mt-24 lg:scroll-mt-[140px] flex flex-col gap-[18px] pt-2">
            <h2 className="font-ibm-plex text-[22px] md:text-[24px] font-bold leading-tight text-ink">{contactTitle}</h2>
            <P>{contactSubtitle}</P>
            {/* The form is the primary action, deliberately not the email: a bare
                `mailto:` does nothing on a phone with no mail app, and on
                2026-08-30 a stuck reader tapped it four times and gave up. */}
            <div className={raisedCardClass('rounded-[4px] p-5 flex flex-col gap-3.5')}>
              <Link href="/contact" className={raisedButtonClass('primary', 'sm', 'self-start')}>
                {contactFormLabel}
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />
              </Link>
              <div className="flex flex-col gap-1.5">
                <a
                  href={`mailto:${contactEmail}`}
                  className="font-sans text-[15px] font-semibold text-ink hover:text-flame transition-colors"
                >
                  {contactEmail}
                </a>
                <span className="font-mono text-[10px] tracking-[0.09em] uppercase text-ink-muted">{contactLocation}</span>
              </div>
            </div>
          </section>
        )}

        {crossLinks && crossLinks.length > 0 ? (
          <div data-md-skip className="flex flex-wrap gap-2.5">
            {crossLinks.map((link) => (
              <Link key={link.href} href={link.href} className={raisedButtonClass('neutral', 'sm')}>
                {link.label}
                <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-flame" strokeWidth={2.5} />
              </Link>
            ))}
          </div>
        ) : null}

        {pair && (pair.prev || pair.next) ? (
          <nav data-md-skip className="flex flex-col sm:flex-row gap-4 pt-5">
            {pair.prev ? (
              <Link
                href={pair.prev.href}
                className="flex-1 flex flex-col gap-1 px-4 py-3.5 bg-white border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink transition-colors"
              >
                <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
                  {pairLabels.prev}
                </span>
                <span className="font-sans text-[15px] font-semibold text-ink">← {pair.prev.label}</span>
              </Link>
            ) : (
              <span className="hidden sm:block flex-1" />
            )}
            {pair.next ? (
              <Link
                href={pair.next.href}
                className="flex-1 flex flex-col gap-1 px-4 py-3.5 bg-white border-[1.5px] border-[#D8D3C9] rounded-[4px] hover:border-ink transition-colors sm:items-end sm:text-right"
              >
                <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
                  {pairLabels.next}
                </span>
                <span className="font-sans text-[15px] font-semibold text-ink">{pair.next.label} →</span>
              </Link>
            ) : (
              <span className="hidden sm:block flex-1" />
            )}
          </nav>
        ) : null}

        {/* Was a card pinned under the sidebar on every page; one line at the
            end of what the reader just read is enough. */}
        <p data-md-skip className="pt-2 font-sans text-[13px] leading-[20px] text-ink-muted">
          {help('title')}{' '}
          <Link href="/contact" className="font-semibold text-ink-soft underline underline-offset-2 hover:text-flame">
            {help('cta')}
          </Link>
        </p>
      </article>

      {/* One row is not an index. A single-section page gets its width back. */}
      {allTocRows > 1 ? (
        <DocsToc
          items={sections.map((section) => ({
            id: section.id,
            title: section.title,
            meta: section.tocMeta,
            subItems: section.subItems,
          }))}
          contactLabel={showContact ? contactSectionLabel : undefined}
          headerLabel={tocHeaderLabel ?? t('onThisPage')}
        />
      ) : null}
    </div>
  )
}

export {
  P,
  Sub,
  List,
  Callout,
  Code,
  Pre,
  renderInlineCode,
  KindBadge,
  ToolTable,
  FieldTable,
  EndpointBar,
  MethodBadge,
  type FieldRow,
  type ToolKind,
  type ToolTableRow,
} from '@/components/docs/docs-primitives'
