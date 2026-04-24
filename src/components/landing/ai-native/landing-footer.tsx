'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'

type FooterLink = { label: string; href: string; external?: boolean }

function FooterLinkItem({ link }: { link: FooterLink }) {
  const className = 'font-sans text-[13px] text-[#555555] hover:text-[#1A1A1A] transition-colors'
  if (link.external) {
    return (
      <a href={link.href} className={className}>
        {link.label}
      </a>
    )
  }
  return (
    <Link href={link.href as never} className={className}>
      {link.label}
    </Link>
  )
}

export function LandingFooter() {
  const t = useTranslations('aiNative.footer')

  const cols: { title: string; links: FooterLink[] }[] = [
    {
      title: t('sections.product'),
      links: [
        { label: t('links.howItWorks'), href: '#how-it-works', external: true },
        { label: t('links.integrations'), href: '#integrations', external: true },
        { label: t('links.examples'), href: '#examples', external: true },
        { label: t('links.pricing'), href: '/pricing' },
      ],
    },
    {
      title: t('sections.platforms'),
      links: [
        { label: 'LinkedIn', href: '/socials/linkedin' },
        { label: 'X', href: '/socials/x' },
        { label: 'Instagram', href: '/socials/instagram' },
        { label: 'TikTok', href: '/socials/tiktok' },
      ],
    },
    {
      title: t('sections.resources'),
      links: [
        { label: t('links.blog'), href: '/blog' },
        { label: t('links.changelog'), href: '/blog' },
        { label: t('links.contact'), href: '/contact' },
      ],
    },
    {
      title: t('sections.legal'),
      links: [
        { label: t('links.privacy'), href: '/privacy' },
        { label: t('links.terms'), href: '/terms' },
        { label: t('links.dataDeletion'), href: '/data-deletion-request' },
      ],
    },
  ]

  const taglineLines = t('tagline').split('\n')

  return (
    <footer className="bg-[#FDFCF9] px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-10 flex flex-col gap-12">
      <div className="flex flex-col lg:flex-row gap-16 lg:gap-20">
        {/* Brand */}
        <div className="flex flex-col gap-6 max-w-[360px]">
          <div className="flex flex-col gap-3">
            <span className="font-playfair font-semibold text-[#1A1A1A] text-[56px] md:text-[64px] tracking-[-0.025em] leading-none">
              Antwork.
            </span>
            <p className="font-sans text-[#555555] text-[14px] leading-[1.7]">
              {taglineLines.map((line, i) => (
                <React.Fragment key={i}>
                  {line}
                  {i < taglineLines.length - 1 && <br />}
                </React.Fragment>
              ))}
            </p>
          </div>
        </div>

        {/* Link columns */}
        <div className="flex-1 grid grid-cols-2 md:grid-cols-4 gap-10 md:gap-16">
          {cols.map((col) => (
            <div key={col.title} className="flex flex-col gap-3.5">
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A] mb-1">
                {col.title.toUpperCase()}
              </span>
              {col.links.map((link) => (
                <FooterLinkItem key={link.label} link={link} />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Bottom */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 pt-6 border-t border-[#E5E2DC]">
        <div className="flex items-center gap-4">
          <span className="font-sans text-[12px] text-[#777777]">{t('copyright')}</span>
          <span className="text-[#CCCCCC]">·</span>
          <span className="inline-flex items-center gap-2 font-sans text-[12px] text-[#16A34A]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
            {t('systemStatus')}
          </span>
        </div>
      </div>
    </footer>
  )
}
