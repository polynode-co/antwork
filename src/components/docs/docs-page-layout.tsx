import React from 'react'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'
import { DocsToc } from '@/components/docs/docs-toc'
import { CopyButton } from '@/components/docs/copy-button'
import { raisedButtonClass, raisedCardClass } from '@/components/ui/raised-button'
import { P } from '@/components/docs/docs-primitives'
import { cn } from '@/lib/utils'

export interface DocsSection {
  id: string
  title: string
  content: React.ReactNode
  /** Right-aligned mono note on the section head — a count, a scope. */
  headMeta?: string
  /** Mono note beside this entry in the rail — "35 tools", "4 scopes". */
  tocMeta?: string
  /** Optional nested TOC entries surfaced under this section in the sidebar.
   *  Each subItem id must correspond to an element rendered inside `content`. */
  subItems?: { id: string; title: string }[]
}

export interface DocsCrossLink {
  href: string
  label: string
}

/** One `LABEL value` pill in the hero strip. `dot` marks a live signal. */
export interface DocsMetaChip {
  label: string
  value: string
  dot?: boolean
}

interface DocsPageLayoutProps {
  eyebrow?: string
  title: string
  subtitle: string
  lastUpdated?: string
  lastUpdatedLabel?: string
  /**
   * Docs-bar trail. The last entry is the current page and is not a link.
   *
   * A plain string is unlinked; `{ label, href }` renders a link. The trail was
   * entirely unlinked, which made the visible breadcrumb decoration — the
   * `BreadcrumbList` JSON-LD beside it carried real URLs, so crawlers had a
   * path back to `/docs` and readers did not.
   */
  breadcrumb?: (string | { label: string; href: string })[]
  metaChips?: DocsMetaChip[]
  /** The one string a reader comes to copy, in the ink pill under the hero. */
  heroUrl?: { value: string; copyLabel: string; copiedLabel: string }
  heroCta?: { href: string; label: string }
  sections: DocsSection[]
  /**
   * Show the contact section. Off by default.
   *
   * It used to be unconditional, which was fine at four pages and is not at
   * seven — the same card seven times, each taking the last row of that page's
   * index. It stays on the two pages where "this looks wrong" is the natural
   * next action.
   */
  showContact?: boolean
  contactEmail: string
  /**
   * Label for the contact-form button. Optional so the three docs pages that
   * pass it stay the only ones that have to know about it.
   */
  contactFormLabel?: string
  contactTitle?: string
  contactSubtitle?: string
  contactLocation?: string
  contactSectionLabel?: string
  tocHeaderLabel?: string
  tocHelp?: { title: string; body: string }
  crossLinks?: DocsCrossLink[]
  /**
   * The pages either side of this one, from `DOCS_SURFACES`.
   *
   * That reading order has existed since the list did and nothing had ever
   * used it — the only way onward from the foot of a page was a flat pile of
   * cross-link chips pointing half of it out of the section.
   */
  neighbours?: {
    prev: { href: string; label: string } | null
    next: { href: string; label: string } | null
  }
  neighbourLabels?: { prev: string; next: string }
}

/**
 * Documentation page layout.
 *
 * Rebuilt on the app's "automate" surface language rather than the older
 * display-type treatment: paper and band, ink hairlines, mono eyebrows, and
 * the flame accent used once per element. The page reads as a spec sheet,
 * which is what it is — a docs bar naming where you are, a hero carrying the
 * facts a reader came for (version, tool count, auth, the server URL), a
 * numbered rail, and numbered section heads under an ink rule.
 *
 * Every prop past `subtitle` is optional, so `/docs/cli` and the per-client
 * pages inherit the chrome without having to fill it.
 *
 * Legal keeps `LegalToc` and its own look; only the scroll-spy shape is shared,
 * deliberately duplicated in `DocsToc` so neither drags the other along.
 */
export function DocsPageLayout({
  eyebrow = 'Docs',
  title,
  subtitle,
  lastUpdated,
  lastUpdatedLabel = 'Last updated',
  breadcrumb,
  metaChips,
  heroUrl,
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
  tocHelp,
  crossLinks,
  neighbours,
  neighbourLabels,
}: DocsPageLayoutProps) {
  const allTocRows = sections.length + (showContact ? 1 : 0)
  return (
    <>
      {(breadcrumb?.length || lastUpdated) && (
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3 border-b border-[#D8D3C9]">
          <>
          {breadcrumb && breadcrumb.length > 0 ? (
            <nav
              aria-label={typeof breadcrumb[0] === 'string' ? breadcrumb[0] : breadcrumb[0].label}
              className="flex items-center gap-[9px] min-w-0"
            >
              {breadcrumb.map((crumb, i) => {
                const label = typeof crumb === 'string' ? crumb : crumb.label
                const href = typeof crumb === 'string' ? null : crumb.href
                const className = cn(
                  'font-mono text-[10px] tracking-[0.12em] uppercase truncate',
                  i === breadcrumb.length - 1 ? 'font-semibold text-ink' : 'text-[#8C857D]'
                )
                return (
                <React.Fragment key={`${label}-${i}`}>
                  {i > 0 && (
                    <span
                      aria-hidden="true"
                      className="font-mono text-[10px] tracking-[0.12em] text-[#8C857D]"
                    >
                      /
                    </span>
                  )}
                  {href ? (
                    <Link href={href} className={cn(className, 'hover:text-flame transition-colors')}>
                      {label}
                    </Link>
                  ) : (
                    <span className={className}>{label}</span>
                  )}
                </React.Fragment>
                )
              })}
            </nav>
          ) : (
            <span />
          )}
          {lastUpdated && (
            <span className="font-mono text-[10px] tracking-[0.09em] uppercase text-ink-muted whitespace-nowrap">
              {lastUpdatedLabel} {lastUpdated}
            </span>
          )}
          </>
        </div>
      )}

      <section className="flex flex-col gap-6 pt-9 md:pt-12 pb-9 md:pb-11 border-b border-rule">
        <div className="flex flex-col gap-3.5">
          <span className="font-mono text-[11px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {eyebrow}
          </span>
          <h1 className="font-ibm-plex text-[34px] md:text-[46px] font-bold leading-[1.05] tracking-[-0.01em] text-ink">
            {title}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] leading-[27px] text-ink-soft max-w-[640px]">
            {subtitle}
          </p>
        </div>

        {metaChips && metaChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-[9px]">
            {metaChips.map((chip) => (
              <span
                key={chip.label}
                className="inline-flex items-center gap-2 px-[11px] py-[7px] bg-paper border border-[#D8D3C9] rounded-[3px]"
              >
                {chip.dot && (
                  <span aria-hidden="true" className="w-1.5 h-1.5 shrink-0 rounded-full bg-flame" />
                )}
                <span className="font-mono text-[9px] tracking-[0.11em] uppercase text-[#8C857D]">
                  {chip.label}
                </span>
                <span className="font-mono text-[11px] font-semibold text-ink whitespace-nowrap">
                  {chip.value}
                </span>
              </span>
            ))}
          </div>
        )}

        {(heroUrl || heroCta) && (
          <div className="flex flex-wrap items-center gap-3">
            {heroUrl && (
              <span className="inline-flex items-center gap-3 max-w-full px-[14px] py-[11px] bg-ink rounded-[4px]">
                <code className="font-mono text-[12px] md:text-[13px] text-paper break-all">
                  {heroUrl.value}
                </code>
                <CopyButton
                  value={heroUrl.value}
                  label={heroUrl.copyLabel}
                  copiedLabel={heroUrl.copiedLabel}
                  iconOnly
                  className="text-[#8C857D] hover:text-paper"
                />
              </span>
            )}
            {heroCta && (
              <a
                href={heroCta.href}
                className={raisedButtonClass('primary', 'md')}
              >
                {heroCta.label}
                <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
              </a>
            )}
          </div>
        )}
      </section>

      {/* The in-page index moves to the RIGHT of the article. The section's own
          pages are the left sidebar now, and two rails on the same side would
          be one list of pages stacked on a different list of headings. */}
      <div className="flex gap-10 xl:gap-14 pt-10 md:pt-11 pb-16 md:pb-[72px]">
        <main className="flex-1 min-w-0 flex flex-col gap-12 md:gap-14">
          {sections.map((section, i) => (
            <section key={section.id} id={section.id} className="scroll-mt-24 flex flex-col gap-5">
              <SectionHead num={i + 1} title={section.title} meta={section.headMeta} />
              <div className="flex flex-col gap-4">{section.content}</div>
            </section>
          ))}

          {showContact && (
          <section id="contact" className="scroll-mt-24 flex flex-col gap-5">
            <SectionHead num={sections.length + 1} title={contactTitle} />
            <P>{contactSubtitle}</P>
            {/* The form is the primary action, and deliberately not the email.
                A bare `mailto:` is the only support affordance a stuck reader
                had here, and on Android Chrome with no mail app registered it
                does nothing at all — no handler, no error, no feedback. On
                2026-08-30 a signup who could not attach media reached this
                section, tapped the address four times in six seconds
                (`$rageclick`), and gave up; no mail ever arrived.

                The address stays, because on a desktop with a mail client it
                is the faster path and some readers want to see who they are
                writing to. It is just no longer the only way out. */}
            <div className={raisedCardClass('rounded-[4px] p-5 flex flex-col gap-3.5')}>
              {/* `self-start` because the card is a flex column: without it the
                  button stretches edge to edge and reads as a banner rather
                  than the button the rest of the site uses. */}
              <Link
                href="/contact"
                className={raisedButtonClass('primary', 'sm', 'self-start')}
              >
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
                <span className="font-mono text-[10px] tracking-[0.09em] uppercase text-ink-muted">
                  {contactLocation}
                </span>
              </div>
            </div>
          </section>
          )}

          {neighbours && (neighbours.prev || neighbours.next) ? (
            <nav className="flex flex-col sm:flex-row gap-3 pt-2">
              {neighbours.prev ? (
                <Link
                  href={neighbours.prev.href}
                  className="flex-1 flex flex-col gap-1 p-4 border border-rule rounded-[4px] hover:border-ink transition-colors"
                >
                  <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
                    {neighbourLabels?.prev}
                  </span>
                  <span className="font-sans text-[15px] font-semibold text-ink">
                    {neighbours.prev.label}
                  </span>
                </Link>
              ) : (
                <span className="flex-1" />
              )}
              {neighbours.next ? (
                <Link
                  href={neighbours.next.href}
                  className="flex-1 flex flex-col gap-1 p-4 border border-rule rounded-[4px] hover:border-ink transition-colors sm:text-right"
                >
                  <span className="font-mono text-[9px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]">
                    {neighbourLabels?.next}
                  </span>
                  <span className="font-sans text-[15px] font-semibold text-ink">
                    {neighbours.next.label}
                  </span>
                </Link>
              ) : (
                <span className="flex-1" />
              )}
            </nav>
          ) : null}

          {crossLinks && crossLinks.length > 0 ? (
            <div className="flex flex-col gap-5">
              <span className="h-px bg-rule" />
              <div className="flex flex-wrap gap-2.5">
                {crossLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={raisedButtonClass('neutral', 'sm')}
                  >
                    {link.label}
                    <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-flame" strokeWidth={2.5} />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </main>

        {/* One row is not an index. A single-section page (the tool
            catalogue) gets its width back instead. */}
        {allTocRows > 1 ? (
        <DocsToc
          items={sections.map((section) => ({
            id: section.id,
            title: section.title,
            meta: section.tocMeta,
            subItems: section.subItems,
          }))}
          contactLabel={showContact ? contactSectionLabel : undefined}
          headerLabel={tocHeaderLabel}
          help={tocHelp}
        />
        ) : null}
      </div>
    </>
  )
}

/**
 * The cluster's motif: a mono ordinal in flame, the title, and an ink rule.
 *
 * The rule replaced a floating orange tick. On a page of nine sections the
 * tick read as decoration; a hard edge under the title is what tells a
 * scrolling reader a new section started.
 */
function SectionHead({ num, title, meta }: { num: number; title: string; meta?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 pb-1 border-b-[1.5px] border-ink">
      <span className="font-mono text-[12px] font-semibold text-flame">
        {String(num).padStart(2, '0')}
      </span>
      <h2 className="flex-1 min-w-0 font-ibm-plex text-[22px] md:text-[27px] font-bold leading-tight text-ink">
        {title}
      </h2>
      {meta && (
        <span className="font-mono text-[9px] tracking-[0.11em] uppercase text-[#8C857D] whitespace-nowrap">
          {meta}
        </span>
      )}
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
  type ToolKind,
  type ToolTableRow,
} from '@/components/docs/docs-primitives'
