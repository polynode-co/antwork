"use client";

import React from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { useTranslations } from 'next-intl';

interface FooterProps {
  className?: string;
}

const footerSections = [
  {
    labelKey: 'sections.integrations' as const,
    links: [
      { href: '/docs/mcp/claude-code' as const, label: 'claude code' },
      { href: '/docs/mcp/claude-desktop' as const, label: 'claude desktop' },
      { href: '/docs/mcp/cursor' as const, label: 'cursor' },
      { href: '/docs/mcp/windsurf' as const, label: 'windsurf' },
      { href: '/docs/mcp/chatgpt' as const, label: 'chatgpt' },
      { href: '/docs/mcp/vscode' as const, label: 'vs code' },
      { href: '/docs/mcp/gemini-cli' as const, label: 'gemini cli' },
      { href: '/docs/mcp/openclaw' as const, label: 'openclaw' },
      { href: '/docs/mcp/jetbrains' as const, label: 'jetbrains' },
    ],
  },
  {
    labelKey: 'sections.platforms' as const,
    links: [
      { href: '/socials/linkedin' as const, label: 'linkedin' },
      { href: '/socials/x' as const, label: 'x / twitter' },
      { href: '/socials/instagram' as const, label: 'instagram' },
      { href: '/socials/facebook' as const, label: 'facebook' },
      { href: '/socials/youtube' as const, label: 'youtube' },
      { href: '/socials/tiktok' as const, label: 'tiktok' },
      { href: '/socials/threads' as const, label: 'threads' },
      { href: '/socials/pinterest' as const, label: 'pinterest' },
    ],
  },
  {
    labelKey: 'sections.product' as const,
    links: [
      { href: '/features' as const, labelKey: 'links.features' as const },
      { href: '/tools' as const, labelKey: 'links.freeTools' as const },
      { href: '/pricing' as const, labelKey: 'links.pricing' as const },
      { href: '/docs' as const, labelKey: 'links.docs' as const },
      { href: '/blog' as const, labelKey: 'links.blog' as const },
    ],
  },
  {
    labelKey: 'sections.solutions' as const,
    links: [
      { href: '/solutions/agencies' as const, labelKey: 'links.forAgencies' as const },
      { href: '/solutions/community-managers' as const, labelKey: 'links.forCommunityManagers' as const },
      { href: '/solutions/content-creators' as const, labelKey: 'links.forContentCreators' as const },
      { href: '/solutions/startups' as const, labelKey: 'links.forStartups' as const },
      { href: '/solutions/businesses' as const, labelKey: 'links.forBusinesses' as const },
    ],
  },
  {
    labelKey: 'sections.company' as const,
    links: [
      { href: '/contact' as const, labelKey: 'links.contact' as const },
      { href: '/login' as const, labelKey: 'links.signIn' as const },
      { href: '/privacy' as const, labelKey: 'links.privacyPolicy' as const },
      { href: '/terms' as const, labelKey: 'links.termsOfService' as const },
    ],
  },
  {
    labelKey: 'sections.compare' as const,
    links: [
      { href: '/compare/antwork-vs-hootsuite' as const, label: 'vs hootsuite' },
      { href: '/compare/antwork-vs-buffer' as const, label: 'vs buffer' },
      { href: '/compare/antwork-vs-sprout-social' as const, label: 'vs sprout social' },
    ],
  },
];

export function Footer({ className }: FooterProps) {
  const currentYear = new Date().getFullYear();
  const t = useTranslations('landing.footer');

  return (
    <footer className={`bg-[#0A0A0A] border-t border-[#1a1a1a] ${className || ''}`}>
      <div className="px-6 md:px-12 lg:px-[120px]">
        {/* Main Footer Content */}
        <div className="py-12 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-8">
          {/* Brand Section */}
          <div className="space-y-4 col-span-2 md:col-span-1">
            <div className="flex items-center gap-2">
              <span className="font-jetbrains text-lg font-bold text-palette-orange">&gt;</span>
              <span className="font-jetbrains text-base font-medium text-[#FAFAFA]">antwork</span>
            </div>
            <p className="font-ibm-plex text-xs text-[#4B5563] leading-relaxed lowercase">
              {t('description')}
            </p>
            <a
              href="mailto:iker.gonzalez@antwork.io"
              className="inline-block font-jetbrains text-xs text-[#6B7280] hover:text-palette-orange transition-colors lowercase"
            >
              iker.gonzalez@antwork.io
            </a>
          </div>

          {/* Link Sections */}
          {footerSections.map((section) => (
            <div key={section.labelKey}>
              <h3 className="font-jetbrains text-[11px] text-palette-orange tracking-wider lowercase mb-4">
                {'// '}{t(section.labelKey)}
              </h3>
              <ul className="space-y-2.5">
                {section.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="font-ibm-plex text-[13px] text-[#6B7280] hover:text-[#FAFAFA] transition-colors lowercase"
                    >
                      {'labelKey' in link ? t(link.labelKey) : link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom Bar */}
        <div className="py-6 border-t border-[#1a1a1a]">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <span className="font-ibm-plex text-xs text-[#4B5563] lowercase">
              &copy; {currentYear} antwork.io
            </span>
            <div className="flex items-center gap-6">
              <div className="flex items-center gap-2 font-jetbrains text-xs text-[#4B5563] lowercase">
                <span>{t('builtBy')}</span>
                <Image
                  src="/profile-croped.jpg"
                  alt="Iker"
                  width={24}
                  height={24}
                  className="h-6 w-6 rounded-full border border-[#1a1a1a] object-cover"
                />
                <span className="text-[#6B7280]">iker</span>
              </div>
              <span className="hidden md:inline font-jetbrains text-xs text-[#4B5563] lowercase">
                {t('findMeOn')}
              </span>
              <a
                href="https://github.com/iker-gonzalez"
                target="_blank"
                rel="noopener noreferrer"
                className="font-jetbrains text-xs text-[#4B5563] hover:text-[#FAFAFA] transition-colors lowercase"
              >
                github
              </a>
              <a
                href="https://x.com/ikerbuilds"
                target="_blank"
                rel="noopener noreferrer"
                className="font-jetbrains text-xs text-[#4B5563] hover:text-[#FAFAFA] transition-colors lowercase"
              >
                x/twitter
              </a>
              <a
                href="https://www.linkedin.com/in/ikgonzal/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-jetbrains text-xs text-[#4B5563] hover:text-[#FAFAFA] transition-colors lowercase"
              >
                linkedin
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
