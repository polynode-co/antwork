import React from 'react'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'
import { DocsToc } from '@/components/docs/docs-toc'
import { CopyButton } from '@/components/docs/copy-button'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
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
  /** Docs-bar trail. The last entry is the current page and is not a link. */
  breadcrumb?: string[]
  metaChips?: DocsMetaChip[]
  /** The one string a reader comes to copy, in the ink pill under the hero. */
  heroUrl?: { value: string; copyLabel: string; copiedLabel: string }
  heroCta?: { href: string; label: string }
  sections: DocsSection[]
  contactEmail: string
  contactTitle?: string
  contactSubtitle?: string
  contactLocation?: string
  contactSectionLabel?: string
  tocHeaderLabel?: string
  tocHelp?: { title: string; body: string }
  crossLinks?: DocsCrossLink[]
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
  contactEmail,
  contactTitle = 'Contact',
  contactSubtitle = 'Questions, integration help, or bugs? Reach out.',
  contactLocation = 'Antwork · Spain · EU',
  contactSectionLabel = 'Contact',
  tocHeaderLabel,
  tocHelp,
  crossLinks,
}: DocsPageLayoutProps) {
  // Capped at the header's own 1280, so a 1440 window renders the canvas
  // exactly and a 27" one stops growing instead of stretching a paragraph to
  // 200 characters. The footer is deliberately full-bleed and stays that way.
  const gutter = 'w-full max-w-[1280px] mx-auto px-6 md:px-12 lg:px-[80px]'

  return (
    <div className="bg-paper text-ink min-h-screen">
      <LandingHeader />

      {(breadcrumb?.length || lastUpdated) && (
        <div className="bg-band border-b border-[#D8D3C9]">
        <div
          className={cn(gutter, 'flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3')}
        >
          {breadcrumb && breadcrumb.length > 0 ? (
            <nav
              aria-label={breadcrumb[0]}
              className="flex items-center gap-[9px] min-w-0"
            >
              {breadcrumb.map((crumb, i) => (
                <React.Fragment key={`${crumb}-${i}`}>
                  {i > 0 && (
                    <span
                      aria-hidden="true"
                      className="font-mono text-[10px] tracking-[0.12em] text-[#8C857D]"
                    >
                      /
                    </span>
                  )}
                  <span
                    className={cn(
                      'font-mono text-[10px] tracking-[0.12em] uppercase truncate',
                      i === breadcrumb.length - 1
                        ? 'font-semibold text-ink'
                        : 'text-[#8C857D]'
                    )}
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>
          ) : (
            <span />
          )}
          {lastUpdated && (
            <span className="font-mono text-[10px] tracking-[0.09em] uppercase text-ink-muted whitespace-nowrap">
              {lastUpdatedLabel} {lastUpdated}
            </span>
          )}
        </div>
        </div>
      )}

      <div className="border-b border-rule">
      <section className={cn(gutter, 'flex flex-col gap-6 pt-10 md:pt-[54px] pb-9 md:pb-11')}>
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
                className={raisedClass(
                  'primary',
                  'gap-2 px-[17px] py-[11px] rounded-[4px] font-sans text-[14px] font-semibold'
                )}
              >
                {heroCta.label}
                <ArrowRight aria-hidden="true" className="w-[15px] h-[15px]" strokeWidth={2.5} />
              </a>
            )}
          </div>
        )}
      </section>
      </div>

      <div className={cn(gutter, 'flex gap-10 lg:gap-16 pt-10 md:pt-11 pb-16 md:pb-[72px]')}>
        <DocsToc
          items={sections.map((s) => ({
            id: s.id,
            title: s.title,
            meta: s.tocMeta,
            subItems: s.subItems,
          }))}
          contactLabel={contactSectionLabel}
          headerLabel={tocHeaderLabel}
          help={tocHelp}
        />

        <main className="flex-1 min-w-0 flex flex-col gap-12 md:gap-14">
          {sections.map((section, i) => (
            <section key={section.id} id={section.id} className="scroll-mt-24 flex flex-col gap-5">
              <SectionHead num={i + 1} title={section.title} meta={section.headMeta} />
              <div className="flex flex-col gap-4">{section.content}</div>
            </section>
          ))}

          <section id="contact" className="scroll-mt-24 flex flex-col gap-5">
            <SectionHead num={sections.length + 1} title={contactTitle} />
            <P>{contactSubtitle}</P>
            <div className={raisedCardClass('rounded-[4px] p-5 flex flex-col gap-1.5')}>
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
          </section>

          {crossLinks && crossLinks.length > 0 ? (
            <div className="flex flex-col gap-5">
              <span className="h-px bg-rule" />
              <div className="flex flex-wrap gap-2.5">
                {crossLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={raisedClass(
                      'neutral',
                      'gap-2 px-[15px] py-[10px] rounded-[4px] font-sans text-[13.5px] font-semibold'
                    )}
                  >
                    {link.label}
                    <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 text-flame" strokeWidth={2.5} />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </main>
      </div>

      <LandingFooter />
    </div>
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
  KindBadge,
  ToolTable,
  type ToolKind,
  type ToolTableRow,
} from '@/components/docs/docs-primitives'
