'use client'

import React from 'react'
import Image from 'next/image'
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
        { label: t('links.howItWorks'), href: '/#how-it-works' },
        { label: t('links.useCases'), href: '/#use-cases' },
        { label: t('links.integrations'), href: '/#integrations' },
        { label: t('links.pricing'), href: '/pricing' },
      ],
    },
    {
      title: t('sections.features'),
      links: [
        { label: t('links.features.all'), href: '/features' },
        { label: t('links.features.connectYourAi'), href: '/features/connect-your-ai' },
        { label: t('links.features.brandDna'), href: '/features/brand-dna' },
        { label: t('links.features.voiceProfiles'), href: '/features/voice-profiles' },
        { label: t('links.features.aiContent'), href: '/features/ai-content' },
        { label: t('links.features.scheduling'), href: '/features/scheduling' },
      ],
    },
    {
      title: t('sections.solutions'),
      links: [
        { label: t('links.solutions.agencies'), href: '/solutions/agencies' },
        { label: t('links.solutions.startups'), href: '/solutions/startups' },
        { label: t('links.solutions.businesses'), href: '/solutions/businesses' },
        { label: t('links.solutions.contentCreators'), href: '/solutions/content-creators' },
        { label: t('links.solutions.communityManagers'), href: '/solutions/community-managers' },
      ],
    },
    {
      title: t('sections.platforms'),
      links: [
        { label: 'LinkedIn', href: '/socials/linkedin' },
        { label: 'X', href: '/socials/x' },
        { label: 'Instagram', href: '/socials/instagram' },
        { label: 'TikTok', href: '/socials/tiktok' },
        { label: 'Facebook', href: '/socials/facebook' },
        { label: 'Threads', href: '/socials/threads' },
        { label: 'YouTube', href: '/socials/youtube' },
        { label: 'Pinterest', href: '/socials/pinterest' },
      ],
    },
    {
      title: t('sections.freeTools'),
      links: [
        { label: t('links.tools.all'), href: '/tools' },
        { label: t('links.tools.characterCounter'), href: '/tools/character-counter' },
        { label: t('links.tools.engagementCalculator'), href: '/tools/engagement-calculator' },
        { label: t('links.tools.fontGenerator'), href: '/tools/font-generator' },
        { label: t('links.tools.imageSizeGuide'), href: '/tools/image-size-guide' },
      ],
    },
    {
      title: t('sections.company'),
      links: [
        { label: t('links.blog'), href: '/blog' },
        { label: t('links.compare'), href: '/compare' },
        { label: t('links.contact'), href: '/contact' },
        { label: t('links.privacy'), href: '/privacy' },
        { label: t('links.terms'), href: '/terms' },
      ],
    },
  ]

  const taglineLines = t('tagline').split('\n')

  return (
    <footer className="bg-[#FDFCF9] px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-10 flex flex-col gap-12">
      <div className="flex flex-col xl:flex-row gap-12 xl:gap-16">
        {/* Brand */}
        <div className="flex flex-col gap-5 max-w-[300px]">
          <Link href="/" className="flex items-center gap-2.5 group">
            <Image
              src="/logo.svg"
              alt="Antwork"
              width={44}
              height={44}
              className="w-11 h-11"
            />
            <span className="font-playfair text-[26px] font-bold text-[#1A1A1A] tracking-tight">
              Antwork
            </span>
          </Link>
          <p className="font-sans text-[#555555] text-[14px] leading-[1.7]">
            {taglineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < taglineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </p>
        </div>

        {/* Link columns */}
        <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-x-8 gap-y-10 md:gap-x-10 xl:gap-x-10">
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
          <a
            href="https://www.linkedin.com/in/ikgonzal/"
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-2 font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            <Image
              src="/profile-croped.jpg"
              alt="Iker G."
              width={24}
              height={24}
              className="rounded-full object-cover object-top w-6 h-6 border border-[#E5E2DC]"
            />
            <span>
              Built by{' '}
              <span className="font-semibold text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                Iker
              </span>
            </span>
          </a>
          <span className="text-[#CCCCCC]">·</span>
          <span className="inline-flex items-center gap-2 font-sans text-[12px] text-[#16A34A]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
            {t('systemStatus')}
          </span>
        </div>
        {/* Tiny sign-in entry — tucked away so it doesn't compete with the
            install-first CTA on the landing, but discoverable for returning
            users who land here without using the consent flow. */}
        <Link
          href="/login"
          className="font-sans text-[11.5px] text-[#999999] hover:text-[#1A1A1A] transition-colors"
        >
          Already using Antwork? Sign in →
        </Link>
      </div>
    </footer>
  )
}
