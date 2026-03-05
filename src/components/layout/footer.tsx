"use client";

import React from 'react';
import Image from 'next/image';
import { Link } from '@/i18n/routing';
import { Mail } from 'lucide-react';
import { useTranslations } from 'next-intl';

interface FooterProps {
  className?: string;
}

const Logo = ({ name, icon, className }: { name: string, icon: React.ReactNode, className?: string }) => (
  <div className={`flex items-center space-x-3 ${className || ''}`}>
    <div className="flex items-center justify-center h-10">
      {icon}
    </div>
    <span className="font-bold text-xl leading-none flex items-start pt-1">{name}</span>
  </div>
);

export function Footer({ className }: FooterProps) {
  const currentYear = new Date().getFullYear();
  const t = useTranslations('landing.footer');

  return (
    <footer className={`bg-palette-navy border-t border-palette-gold/20 text-palette-cream ${className || ''}`}>
      <div className="container mx-auto px-6">
        {/* Main Footer Content */}
        <div className="py-12 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-6 md:gap-8 lg:gap-8">
          {/* Brand Section */}
          <div className="space-y-4 col-span-2 md:col-span-1">
            <Logo 
              name={process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} 
              className="text-palette-cream"
              icon={
                <Image 
                  src="/logo.svg" 
                  alt={`${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} Logo`} 
                  width={40} 
                  height={40} 
                  className="filter brightness-0 invert object-contain" 
                />
              }
            />
            <p className="text-palette-cream/70 text-sm leading-relaxed">
              {t('description')}
            </p>
            {/* Social Links */}
            <div className="flex space-x-4 pt-2">
<a 
                href="mailto:hello@antwork.io" 
                className="w-10 h-10 rounded-full bg-palette-cream/10 hover:bg-palette-gold/20 flex items-center justify-center transition-colors group"
                aria-label="Email"
              >
                <Mail className="w-5 h-5 text-palette-cream/70 group-hover:text-palette-gold transition-colors" />
              </a>
            </div>
          </div>

          {/* Product Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              {t('sections.product')}
            </h3>
            <ul className="space-y-3">
              <li>
                <Link 
                  href="/features"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.features')}
                </Link>
              </li>
              <li>
                <Link 
                  href="/tools"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.freeTools')}
                </Link>
              </li>
              <li>
                <Link 
                  href="/pricing"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.pricing')}
                </Link>
              </li>
              <li>
                <Link 
                  href="/blog"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.blog')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Compare Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              {t('sections.compare')}
            </h3>
            <ul className="space-y-3">
              <li>
                <Link
                  href="/compare/antwork-vs-hootsuite"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Antwork vs Hootsuite
                </Link>
              </li>
              <li>
                <Link
                  href="/compare/antwork-vs-buffer"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Antwork vs Buffer
                </Link>
              </li>
              <li>
                <Link
                  href="/compare/antwork-vs-sprout-social"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Antwork vs Sprout Social
                </Link>
              </li>
            </ul>
          </div>

          {/* Solutions Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              {t('sections.solutions')}
            </h3>
            <ul className="space-y-3">
              <li>
                <Link
                  href="/solutions/agencies"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.forAgencies')}
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/community-managers"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.forCommunityManagers')}
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/content-creators"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.forContentCreators')}
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/startups"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.forStartups')}
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/businesses"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.forBusinesses')}
                </Link>
              </li>
            </ul>
          </div>
          
          {/* Company Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              {t('sections.company')}
            </h3>
            <ul className="space-y-3">
              <li>
                <Link
                  href="/contact"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.contact')}
                </Link>
              </li>
              <li>
                <Link 
                  href="/login"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.signIn')}
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal Links */}
          <div>
            <h3 className="font-semibold text-palette-gold text-sm uppercase tracking-wider mb-4">
              {t('sections.legal')}
            </h3>
            <ul className="space-y-3">
              <li>
                <Link 
                  href="/privacy"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.privacyPolicy')}
                </Link>
              </li>
              <li>
                <Link 
                  href="/terms"
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.termsOfService')}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="py-6 border-t border-palette-cream/10">
          <div className="flex flex-col md:flex-row justify-between items-center space-y-4 md:space-y-0">
            <p className="text-palette-cream/60 text-sm">
              © {currentYear} {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}. {t('bottom.allRightsReserved')}
            </p>
            <span className="text-palette-cream/60 text-sm">
              {t('bottom.madeWithLove')} <span className="text-palette-gold">♥</span> {t('bottom.forCreators')}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
