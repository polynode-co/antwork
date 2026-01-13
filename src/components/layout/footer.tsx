"use client";

import React from 'react';
import Image from 'next/image';
import { Linkedin, Mail } from 'lucide-react';
import { useTranslations, useLocale } from 'next-intl';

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
  const locale = useLocale();
  
  // Helper to get locale-prefixed path
  const getLocalePath = (path: string) => {
    return locale === 'en' ? path : `/${locale}${path}`;
  };

  return (
    <footer className={`bg-palette-navy border-t border-palette-gold/20 text-palette-cream ${className || ''}`}>
      <div className="container mx-auto px-6">
        {/* Main Footer Content */}
        <div className="py-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-12">
          {/* Brand Section */}
          <div className="space-y-4">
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
                href="https://www.linkedin.com/company/antworkx/" 
                target="_blank" 
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full bg-palette-cream/10 hover:bg-palette-gold/20 flex items-center justify-center transition-colors group"
                aria-label="LinkedIn"
              >
                <Linkedin className="w-5 h-5 text-palette-cream/70 group-hover:text-palette-gold transition-colors" />
              </a>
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
                <a 
                  href={getLocalePath('/#features')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.features')}
                </a>
              </li>
              <li>
                <a 
                  href={getLocalePath('/pricing')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.pricing')}
                </a>
              </li>
              <li>
                <a 
                  href={getLocalePath('/#how-it-works')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.howItWorks')}
                </a>
              </li>
              <li>
                <a 
                  href={getLocalePath('/#testimonials')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.testimonials')}
                </a>
              </li>
              <li>
                <a 
                  href={getLocalePath('/blog')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  Blog
                </a>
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
                <a 
                  href={getLocalePath('/#about')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.aboutUs')}
                </a>
              </li>
              <li>
                <a 
                  href={getLocalePath('/login')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.signIn')}
                </a>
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
                <a 
                  href={getLocalePath('/privacy')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.privacyPolicy')}
                </a>
              </li>
              <li>
                <a 
                  href={getLocalePath('/terms')}
                  className="text-palette-cream/70 hover:text-palette-gold transition-colors text-sm"
                >
                  {t('links.termsOfService')}
                </a>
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
            <div className="flex items-center space-x-6 text-sm">
              <span className="text-palette-cream/60">
                {t('bottom.madeWithLove')} <span className="text-palette-gold">♥</span> {t('bottom.forCreators')}
              </span>
              <div className="flex items-center space-x-2">
                <span className="text-palette-cream/60 text-sm">
                  {t('bottom.partOf')}
                </span>
                <a 
                  href="https://polynode.co" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="flex items-center space-x-2 hover:opacity-80 transition-opacity"
                >
                  <Image 
                    src="/polynode-logo.png" 
                    alt="Polynode Logo" 
                    width={20} 
                    height={20} 
                    className="object-contain" 
                  />
                  <span className="text-palette-gold hover:text-palette-gold/80 transition-colors font-medium">
                    Polynode
                  </span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
