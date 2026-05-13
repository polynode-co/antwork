import React from 'react'
import { Link } from '@/i18n/routing'
import { LegalToc } from '@/components/legal/legal-toc'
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
 * Documentation page layout — cream/Playfair editorial header + sticky TOC +
 * serif body. Mirrors the legal-page layout's visual language so legal and
 * docs feel like one editorial system, but uses docs-specific eyebrow text
 * and configurable cross-links instead of legal's hardcoded Privacy/Terms.
 *
 * Reuses `LegalToc` since the scroll-spy logic is identical — the only
 * difference vs the legal layout is presentation.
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

      {/* Editorial hero */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-12 md:pb-16">
        <div className="max-w-[1200px] mx-auto flex flex-col gap-5">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              {eyebrow}
            </span>
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[40px] md:text-[56px] lg:text-[64px] leading-[1.04] tracking-[-0.025em] max-w-[900px]">
            {title}
          </h1>
          <p className="font-sans text-[#555555] text-[15px] md:text-[17px] leading-[1.6] max-w-[680px]">
            {subtitle}
          </p>
          {lastUpdated ? (
            <div className="flex items-center gap-3 pt-2 font-sans text-[12px] text-[#777777]">
              <span>{lastUpdatedLabel}: {lastUpdated}</span>
              <span className="text-[#CCCCCC]">·</span>
              <span className="text-[#FF6D1F] font-semibold">antwork.io</span>
            </div>
          ) : null}
        </div>
      </section>

      <div className="border-t border-[#E5E2DC]" />

      {/* Body: TOC + content */}
      <div className="max-w-[1200px] mx-auto px-6 md:px-12 lg:px-[72px] py-12 flex gap-12 lg:gap-16">
        <LegalToc
          items={sections.map((s) => ({ id: s.id, title: s.title, subItems: s.subItems }))}
          contactLabel={contactSectionLabel}
          headerLabel={tocHeaderLabel}
        />

        <main className="flex-1 min-w-0 max-w-[760px]">
          {sections.map((section, idx) => (
            <React.Fragment key={section.id}>
              {idx > 0 && <hr className="my-14 border-[#E5E2DC]" />}
              <section id={section.id} className="scroll-mt-[120px]">
                <h2 className="font-playfair font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.018em] leading-[1.15] mb-5">
                  {section.title}
                </h2>
                <div className="flex flex-col gap-4">{section.content}</div>
              </section>
            </React.Fragment>
          ))}

          {/* Contact block */}
          <hr className="my-14 border-[#E5E2DC]" />
          <section id="contact" className="scroll-mt-[120px]">
            <h2 className="font-playfair font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.018em] leading-[1.15] mb-5">
              {contactTitle}
            </h2>
            <p className="font-sans text-[15px] text-[#555555] leading-[1.65] mb-5">
              {contactSubtitle}
            </p>
            <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 flex flex-col gap-1.5">
              <a
                href={`mailto:${contactEmail}`}
                className="font-sans text-[15px] font-semibold text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
              >
                {contactEmail}
              </a>
              <p className="font-sans text-[12px] text-[#777777]">{contactLocation}</p>
            </div>
          </section>

          {/* Cross-links */}
          {crossLinks && crossLinks.length > 0 ? (
            <>
              <hr className="my-14 border-[#E5E2DC]" />
              <div className="flex items-center gap-6 flex-wrap">
                {crossLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="font-sans text-[13px] text-[#777777] hover:text-[#FF6D1F] transition-colors"
                  >
                    {link.label}
                  </Link>
                ))}
              </div>
            </>
          ) : null}
        </main>
      </div>

      <LandingFooter />
    </div>
  )
}

/** Body paragraph */
export function P({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-sans text-[15px] text-[#1A1A1A] leading-[1.7]">{children}</p>
  )
}

/** Subsection heading */
export function Sub({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-playfair font-semibold text-[20px] text-[#1A1A1A] tracking-[-0.012em] pt-4">
      {children}
    </h3>
  )
}

/** Marker-style list — matches the legal pages' visual language. */
export function List({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-2.5">
          <span className="font-sans text-[15px] text-[#FF6D1F] leading-[1.7] mt-0">›</span>
          <span className="font-sans text-[15px] text-[#1A1A1A] leading-[1.7]">{item}</span>
        </li>
      ))}
    </ul>
  )
}

/** Warning / heads-up callout. */
export function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3 p-4 bg-[#FFF6E5] border border-[#F5D38B] items-start">
      <span className="font-sans text-[14px] font-bold text-[#B8730A]">!</span>
      <span className="font-sans text-[14px] text-[#5C4A1F] leading-[1.65]">{children}</span>
    </div>
  )
}

/** Inline code (e.g. for tool names, paths). */
export function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono text-[13px] bg-[#F4F1EA] text-[#1A1A1A] px-1.5 py-0.5 border border-[#E5E2DC]">
      {children}
    </code>
  )
}

/** Block-level code (config snippets, URLs). */
export function Pre({ children }: { children: React.ReactNode }) {
  return (
    <pre className="font-mono text-[13px] bg-[#1A1A1A] text-[#F0EBE0] p-4 overflow-x-auto leading-[1.6] whitespace-pre-wrap break-words">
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
    <div className="border border-[#E5E2DC] overflow-x-auto">
      <table className="w-full text-left">
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.name} className={i > 0 ? 'border-t border-[#E5E2DC]' : ''}>
              <td className="font-mono text-[13px] text-[#1A1A1A] px-4 py-3 align-top whitespace-nowrap">
                {row.name}
              </td>
              <td className="px-4 py-3 align-top w-[100px]">
                {row.kind ? (
                  <span
                    className={`inline-block font-sans text-[10px] font-semibold tracking-[0.1em] uppercase px-1.5 py-0.5 border ${kindClass(
                      row.kind,
                    )}`}
                  >
                    {kindLabel(row.kind)}
                  </span>
                ) : null}
              </td>
              <td className="font-sans text-[14px] text-[#555555] leading-[1.6] px-4 py-3 align-top">
                {renderDesc(row.desc)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
