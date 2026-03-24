import React from 'react'
import { Link } from '@/i18n/routing'
import { LegalToc } from './legal-toc'

export interface LegalSection {
  id: string
  title: string
  content: React.ReactNode
}

interface LegalPageLayoutProps {
  title: string
  subtitle: string
  lastUpdated: string
  sections: LegalSection[]
  contactEmail: string
}

export function LegalPageLayout({ title, subtitle, lastUpdated, sections, contactEmail }: LegalPageLayoutProps) {
  return (
    <div className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-[65px]">
        {/* Hero */}
        <section className="py-16 sm:py-20 px-4 sm:px-8 text-center">
          <div className="max-w-3xl mx-auto space-y-4">
            <span className="font-jetbrains text-[11px] font-semibold text-palette-orange bg-[#1A1A1A] border border-[#2a2a2a] px-4 py-1.5 inline-block">
              {'// legal'}
            </span>
            <h1 className="font-jetbrains text-3xl sm:text-4xl font-bold text-[#FAFAFA]">{title}</h1>
            <p className="font-jetbrains text-sm text-[#6B7280]">{subtitle}</p>
            <div className="flex items-center justify-center gap-4 pt-2">
              <span className="font-jetbrains text-[11px] text-[#4B5563]">last updated: {lastUpdated}</span>
              <span className="font-jetbrains text-[11px] text-[#4B5563]">·</span>
              <span className="font-jetbrains text-[11px] text-palette-orange">antwork.io</span>
            </div>
          </div>
        </section>

        <div className="h-px bg-[#1a1a1a]" />

        {/* Body: TOC + Content */}
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 flex gap-16">
          {/* TOC Sidebar — client component with scroll tracking */}
          <LegalToc items={sections.map(s => ({ id: s.id, title: s.title }))} />

          {/* Content */}
          <main className="flex-1 min-w-0">
            {sections.map((section, idx) => (
              <React.Fragment key={section.id}>
                {idx > 0 && <div className="h-px bg-[#2a2a2a] mt-14 mb-14" />}
                <section id={section.id} className="scroll-mt-[120px]">
                  <h2 className="font-jetbrains text-lg font-bold text-[#FAFAFA] mb-4">
                    {'// '}{section.title}
                  </h2>
                  <div className="space-y-4">
                    {section.content}
                  </div>
                </section>
              </React.Fragment>
            ))}

            {/* Contact block */}
            <div className="h-px bg-[#2a2a2a] mt-14 mb-14" />
            <section id="contact" className="scroll-mt-[120px]">
              <h2 className="font-jetbrains text-lg font-bold text-[#FAFAFA] mb-4">
                {'// contact'}
              </h2>
              <p className="font-jetbrains text-[13px] text-[#6B7280] leading-relaxed mb-4">
                questions? reach out to us.
              </p>
              <div className="bg-[#0F0F0F] border border-[#2a2a2a] p-5 space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-jetbrains text-xs font-bold text-palette-orange">$</span>
                  <a href={`mailto:${contactEmail}`} className="font-jetbrains text-[13px] text-[#FAFAFA] hover:text-palette-orange transition-colors">
                    {contactEmail}
                  </a>
                </div>
                <p className="font-jetbrains text-[11px] text-[#4B5563]">antwork · spain · eu</p>
              </div>
            </section>

            {/* Back links */}
            <div className="h-px bg-[#2a2a2a] mt-14 mb-14" />
            <div className="flex items-center gap-6">
              <Link href="/privacy" className="font-jetbrains text-[11px] text-[#6B7280] hover:text-palette-orange transition-colors">
                {'// privacy policy'}
              </Link>
              <Link href="/terms" className="font-jetbrains text-[11px] text-[#6B7280] hover:text-palette-orange transition-colors">
                {'// terms of service'}
              </Link>
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}

/** Helper: renders a paragraph */
export function P({ children }: { children: React.ReactNode }) {
  return <p className="font-jetbrains text-[13px] text-[#6B7280] leading-relaxed">{children}</p>
}

/** Helper: renders a list with › markers */
export function List({ items }: { items: React.ReactNode[] }) {
  return (
    <div className="space-y-2">
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-2.5">
          <span className="font-jetbrains text-xs text-palette-orange mt-0.5">›</span>
          <span className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">{item}</span>
        </div>
      ))}
    </div>
  )
}

/** Helper: renders a subsection title */
export function Sub({ children }: { children: React.ReactNode }) {
  return <h3 className="font-jetbrains text-sm font-semibold text-[#9CA3AF] pt-4">{children}</h3>
}

/** Helper: renders a callout box */
export function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 p-3.5 bg-[#0F0F0F] border border-[#2a2a2a] items-start">
      <span className="font-jetbrains text-xs font-bold text-palette-orange">[!]</span>
      <span className="font-jetbrains text-xs text-[#6B7280] leading-relaxed">{children}</span>
    </div>
  )
}
