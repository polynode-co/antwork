import React from 'react'
import { Link } from '@/i18n/routing'
import { LegalToc } from './legal-toc'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'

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

/**
 * Cream/Playfair AI-native layout for legal pages (privacy, terms, etc).
 * Editorial header + sticky TOC + serif body. Same content shape as before;
 * only the visual layer changed.
 */
export function LegalPageLayout({ title, subtitle, lastUpdated, sections, contactEmail }: LegalPageLayoutProps) {
  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />

      {/* Editorial hero */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-20 md:pt-24 pb-12 md:pb-16">
        <div className="max-w-[1200px] mx-auto flex flex-col gap-5">
          <h1 className="font-semibold text-[#1A1A1A] text-[40px] md:text-[56px] lg:text-[64px] leading-[1.04] tracking-[-0.025em] max-w-[900px]">
            {title}
          </h1>
          <p className="font-sans text-[#555555] text-[15px] md:text-[17px] leading-[1.6] max-w-[680px]">
            {subtitle}
          </p>
          <div className="flex items-center gap-3 pt-2 font-sans text-[12px] text-[#777777]">
            <span>Last updated: {lastUpdated}</span>
            <span className="text-[#CCCCCC]">·</span>
            <span className="text-[#FF6D1F] font-semibold">antwork.io</span>
          </div>
        </div>
      </section>

      <div className="border-t border-[#E5E2DC]" />

      {/* Body: TOC + content */}
      <div className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-12 pb-20 md:pb-24 flex gap-12 lg:gap-16">
        <LegalToc items={sections.map((s) => ({ id: s.id, title: s.title }))} />

        <main className="flex-1 min-w-0 max-w-[760px]">
          {sections.map((section, idx) => (
            <React.Fragment key={section.id}>
              {idx > 0 && <hr className="my-14 border-[#E5E2DC]" />}
              <section id={section.id} className="scroll-mt-[120px]">
                <h2 className="font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.018em] leading-[1.15] mb-5">
                  {section.title}
                </h2>
                <div className="flex flex-col gap-4">{section.content}</div>
              </section>
            </React.Fragment>
          ))}

          {/* Contact block */}
          <hr className="my-14 border-[#E5E2DC]" />
          <section id="contact" className="scroll-mt-[120px]">
            <h2 className="font-semibold text-[28px] md:text-[32px] text-[#1A1A1A] tracking-[-0.018em] leading-[1.15] mb-5">
              Contact
            </h2>
            <p className="font-sans text-[15px] text-[#555555] leading-[1.65] mb-5">
              Questions? Reach out to us.
            </p>
            <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 flex flex-col gap-1.5">
              <a
                href={`mailto:${contactEmail}`}
                className="font-sans text-[15px] font-semibold text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
              >
                {contactEmail}
              </a>
              <p className="font-sans text-[12px] text-[#777777]">Antwork · Spain · EU</p>
            </div>
          </section>

          {/* Cross-links */}
          <hr className="my-14 border-[#E5E2DC]" />
          <div className="flex items-center gap-6">
            <Link
              href="/privacy"
              className="font-sans text-[13px] text-[#777777] hover:text-[#FF6D1F] transition-colors"
            >
              Privacy policy
            </Link>
            <Link
              href="/terms"
              className="font-sans text-[13px] text-[#777777] hover:text-[#FF6D1F] transition-colors"
            >
              Terms of service
            </Link>
          </div>
        </main>
      </div>

      <LandingFooter />
    </div>
  )
}

/** Helper: renders a paragraph */
export function P({ children }: { children: React.ReactNode }) {
  return (
    <p className="font-sans text-[15px] text-[#1A1A1A] leading-[1.7]">{children}</p>
  )
}

/** Helper: renders a list with check markers */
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

/** Helper: renders a subsection title */
export function Sub({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-semibold text-[20px] text-[#1A1A1A] tracking-[-0.012em] pt-4">
      {children}
    </h3>
  )
}

/** Helper: renders a callout box */
export function Callout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex gap-3 p-4 bg-[#FFF6E5] border border-[#F5D38B] items-start">
      <span className="font-sans text-[14px] font-bold text-[#B8730A]">!</span>
      <span className="font-sans text-[14px] text-[#5C4A1F] leading-[1.65]">{children}</span>
    </div>
  )
}

/** Plain https URLs in a message, as links. */
export function linkify(text: string): React.ReactNode[] {
  return text.split(/(https:\/\/[^\s)]+[^\s).,])/g).map((part, i) =>
    part.startsWith('https://') ? (
      <a key={i} href={part} className="text-palette-orange hover:underline" target="_blank" rel="noopener noreferrer">{part}</a>
    ) : (
      part
    ),
  )
}
