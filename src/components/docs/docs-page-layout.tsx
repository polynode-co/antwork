import React from 'react'
import { Link } from '@/i18n/routing'
import { ArrowRight, Info } from 'lucide-react'
import { DocsToc } from '@/components/docs/docs-toc'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'

export interface DocsSection {
  id: string
  title: string
  content: React.ReactNode
  /** Optional nested TOC entries surfaced under this section in the sidebar.
   *  Each subItem id must correspond to an element rendered inside `content`. */
  subItems?: { id: string; title: string }[]
}

export interface DocsCrossLink {
  href: string
  label: string
}

interface DocsPageLayoutProps {
  eyebrow?: string
  title: string
  subtitle: string
  lastUpdated?: string
  lastUpdatedLabel?: string
  sections: DocsSection[]
  contactEmail: string
  contactTitle?: string
  contactSubtitle?: string
  contactLocation?: string
  contactSectionLabel?: string
  tocHeaderLabel?: string
  crossLinks?: DocsCrossLink[]
}

/**
 * Documentation page layout.
 *
 * Shares its vocabulary with the `/automate` cluster rather than with the legal
 * pages: mono numbered rail, one orange tick per section head, display type at
 * the top, and the raised treatment from `raised-button.tsx` on anything that
 * reads as a card. The two clusters link into each other constantly, and a
 * reader crossing from `/automate/cursor` to `/docs/mcp/cursor` should not feel
 * the seam.
 *
 * Legal keeps `LegalToc` and its own look; only the scroll-spy shape is shared,
 * deliberately duplicated in `DocsToc` so neither drags the other along.
 *
 * `eyebrow` is rendered here for the first time — both docs pages have always
 * passed it and the layout dropped it on the floor.
 */
export function DocsPageLayout({
  eyebrow = 'Docs',
  title,
  subtitle,
  lastUpdated,
  lastUpdatedLabel = 'Last updated',
  sections,
  contactEmail,
  contactTitle = 'Contact',
  contactSubtitle = 'Questions, integration help, or bugs? Reach out.',
  contactLocation = 'Antwork · Spain · EU',
  contactSectionLabel = 'Contact',
  tocHeaderLabel,
  crossLinks,
}: DocsPageLayoutProps) {
  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      <section className="px-6 md:px-12 lg:px-[72px] pt-14 md:pt-20 pb-12 md:pb-16">
        <div className="max-w-[1200px] mx-auto flex flex-col gap-6">
          <div className="flex items-baseline gap-4">
            <span className="font-mono text-[12px] font-bold tracking-[0.28em] text-[#FF6D1F] uppercase">
              {eyebrow}
            </span>
            <span className="grow h-px bg-[#EAE7E0]" />
            {lastUpdated ? (
              <span className="font-mono text-[12px] tracking-[0.1em] text-[#A8A29B] hidden sm:inline">
                {lastUpdatedLabel}: {lastUpdated}
              </span>
            ) : null}
          </div>
          <h1 className="text-[42px] md:text-[62px] lg:text-[74px] font-extrabold tracking-[-0.035em] leading-[0.98] max-w-[16ch]">
            {title}
          </h1>
          <p className="font-sans text-[17px] md:text-[20px] leading-[1.55] text-[#333333] max-w-[52ch]">
            {subtitle}
          </p>
        </div>
      </section>

      <div className="max-w-[1200px] mx-auto px-6 md:px-12 lg:px-[72px] pb-8 flex gap-12 lg:gap-[72px]">
        <DocsToc
          items={sections.map((s) => ({ id: s.id, title: s.title, subItems: s.subItems }))}
          contactLabel={contactSectionLabel}
          headerLabel={tocHeaderLabel}
        />

        {/* Rules between sections are gone: the orange tick over each head does
            that job, and stacked hairlines fought the rail for attention. */}
        <main className="flex-1 min-w-0 max-w-[780px] flex flex-col gap-20 md:gap-24">
          {sections.map((section) => (
            <section key={section.id} id={section.id} className="scroll-mt-24 flex flex-col gap-7">
              <SectionHead title={section.title} />
              <div className="flex flex-col gap-4">{section.content}</div>
            </section>
          ))}

          <section id="contact" className="scroll-mt-24 flex flex-col gap-7">
            <SectionHead title={contactTitle} />
            <p className="font-sans text-[15.5px] leading-[1.7] text-[#555555]">{contactSubtitle}</p>
            <div className={raisedCardClass('bg-[#FDFCF9] p-6 flex flex-col gap-1.5')}>
              <a
                href={`mailto:${contactEmail}`}
                className="font-sans text-[16px] font-semibold text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
              >
                {contactEmail}
              </a>
              <p className="font-mono text-[11px] tracking-[0.1em] text-[#A8A29B] uppercase">
                {contactLocation}
              </p>
            </div>
          </section>

          {crossLinks && crossLinks.length > 0 ? (
            <div className="flex flex-col gap-6">
              <span className="h-px bg-[#EAE7E0]" />
              <div className="flex flex-wrap gap-3.5">
                {crossLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={raisedClass(
                      'neutral',
                      'gap-2.5 px-5 py-3.5 font-sans text-[14.5px] font-medium'
                    )}
                  >
                    {link.label}
                    <ArrowRight
                      aria-hidden="true"
                      className="w-3.5 h-3.5 text-[#FF6D1F]"
                      strokeWidth={2.5}
                    />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </main>
      </div>

      <div className="h-20 md:h-24" />

      <LandingFooter />
    </div>
  )
}

/** The cluster's one motif: an orange tick over the heading. */
function SectionHead({ title }: { title: string }) {
  return (
    <div className="flex flex-col gap-3.5">
      <span className="w-7 h-0.5 bg-[#FF6D1F]" aria-hidden="true" />
      <h2 className="text-[28px] md:text-[38px] font-bold tracking-[-0.025em] leading-[1.1]">
        {title}
      </h2>
    </div>
  )
}

/** Body paragraph */
export function P({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-sans text-[15.5px] text-[#555555] leading-[1.75]">{children}</p>
  )
}

/** Subsection heading */
export function Sub({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[20px] font-bold text-[#1A1A1A] tracking-[-0.015em] pt-4">{children}</h3>
  )
}

/** Marker-style list — matches the legal pages' visual language. */
export function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3">
          <span className="font-mono text-[15px] text-[#FF6D1F] leading-[1.7]">›</span>
          <span className="font-sans text-[15.5px] text-[#555555] leading-[1.75]">{item}</span>
        </li>
      ))}
    </ul>
  )
}

/** Warning / heads-up callout. */
export function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3 items-start bg-[#FAF7F1] border-l-[3px] border-[#FF6D1F] px-5 py-4">
      <Info aria-hidden="true" className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2} />
      <span className="font-sans text-[14px] text-[#555555] leading-[1.65]">{children}</span>
    </div>
  )
}

/** Inline code (e.g. for tool names, paths). */
export function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono text-[13px] bg-[#F4F1EA] text-[#1A1A1A] px-1.5 py-0.5 border border-[#EAE7E0]">
      {children}
    </code>
  )
}

/** Block-level code (config snippets, URLs). */
export function Pre({ children }: { children: React.ReactNode }) {
  return (
    <pre className={raisedCardClass('font-mono text-[13px] bg-[#1A1A1A] text-[#FDFCF9] p-5 leading-[1.75] whitespace-pre-wrap break-words')}>
      {children}
    </pre>
  )
}

/** Splits a description on backticks so `tool_name` style fragments render
 *  as <Code> while keeping plain prose around them. */
function renderDesc(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return parts.map((part, i) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
      <Code key={i}>{part.slice(1, -1)}</Code>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  )
}

/** Tool catalog table — one row per MCP tool, grouped by section above. */
export function ToolTable({
  rows,
}: {
  rows: Array<{ name: string; kind?: 'read' | 'write' | 'destructive'; desc: string }>
}) {
  const kindLabel = (k?: string) =>
    k === 'read' ? 'Read' : k === 'destructive' ? 'Destructive' : k === 'write' ? 'Write' : ''
  const kindClass = (k?: string) =>
    k === 'destructive'
      ? 'text-[#B8730A] bg-[#FFF6E5] border-[#F5D38B]'
      : k === 'read'
      ? 'text-[#3B5C3B] bg-[#EEF5EE] border-[#C9DDC9]'
      : 'text-[#555555] bg-[#F4F1EA] border-[#E5E2DC]'
  return (
    <div className="overflow-x-auto border-t-[1.5px] border-[#1A1A1A]">
      <table className="w-full text-left">
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} className="border-b border-[#EAE7E0]">
              <td className="font-mono text-[13px] text-[#1A1A1A] pr-4 py-4 align-top whitespace-nowrap">
                {row.name}
              </td>
              <td className="pr-4 py-4 align-top w-[110px]">
                {row.kind ? (
                  <span
                    className={`inline-block font-mono text-[10px] font-bold tracking-[0.16em] uppercase px-1.5 py-0.5 border ${kindClass(
                      row.kind,
                    )}`}
                  >
                    {kindLabel(row.kind)}
                  </span>
                ) : null}
              </td>
              <td className="font-sans text-[14px] text-[#555555] leading-[1.65] py-4 align-top">
                {renderDesc(row.desc)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
