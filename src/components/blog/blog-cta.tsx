'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';

export function BlogCta() {
  const t = useTranslations('blogPost');

  return (
    <div className="mt-16 pt-8 border-t border-palette-cream/10">
      <div className="relative overflow-hidden bg-gradient-to-br from-palette-dark-lighter via-palette-dark-lighter to-palette-orange/5 border border-palette-orange/20 rounded-2xl p-10 text-center">
        {/* Decorative glow */}
        <div className="absolute -top-16 -right-16 h-40 w-40 rounded-full bg-palette-orange/10 blur-3xl" />
        <div className="absolute -bottom-12 -left-12 h-32 w-32 rounded-full bg-palette-orange/5 blur-2xl" />

        {/* Decorative ants */}
        <svg className="absolute top-4 left-6 w-6 h-6 text-palette-orange/20 -rotate-45" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" />
          <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
          <ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <svg className="absolute top-10 left-16 w-4 h-4 text-palette-orange/15 -rotate-12" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" />
          <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
          <ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <svg className="absolute bottom-6 right-8 w-7 h-7 text-palette-orange/20 rotate-[135deg]" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" />
          <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
          <ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <svg className="absolute bottom-12 right-20 w-4 h-4 text-palette-orange/10 rotate-[160deg]" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" />
          <ellipse cx="12" cy="9.5" rx="3.5" ry="3" />
          <ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>

        <h3 className="relative text-2xl font-bold text-palette-cream mb-4">
          {t('ctaTitle')}
        </h3>
        <p className="relative text-palette-cream/70 mb-6">
          {t('ctaDescription')}
        </p>
        <Link
          href="/login"
          className="relative inline-block bg-palette-orange text-white px-8 py-3 rounded-lg font-semibold hover:brightness-110 transition-all"
        >
          {t('ctaButton')}
        </Link>
      </div>
    </div>
  );
}
