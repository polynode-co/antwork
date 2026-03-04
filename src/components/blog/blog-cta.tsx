'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { Sparkles } from 'lucide-react';

export function BlogCta() {
  const t = useTranslations('blogPost');

  return (
    <div className="mt-16 pt-8 border-t border-palette-cream/10">
      <div className="relative overflow-hidden rounded-2xl border border-palette-orange/20">
        {/* Background gradient layers */}
        <div className="absolute inset-0 bg-gradient-to-br from-palette-orange/15 via-palette-dark-lighter to-palette-dark-lighter" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-palette-orange/10 via-transparent to-transparent" />

        {/* Decorative glows */}
        <div className="absolute -top-20 -right-20 h-60 w-60 rounded-full bg-palette-orange/15 blur-3xl" />
        <div className="absolute -bottom-16 -left-16 h-48 w-48 rounded-full bg-palette-orange/10 blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-32 w-32 rounded-full bg-palette-orange/5 blur-2xl" />

        {/* Grid pattern overlay */}
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.8) 1px, transparent 1px)', backgroundSize: '24px 24px' }} />

        {/* Decorative ants */}
        <svg className="absolute top-6 left-8 w-8 h-8 text-palette-orange/15 -rotate-45" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" /><ellipse cx="12" cy="9.5" rx="3.5" ry="3" /><ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <svg className="absolute top-14 left-20 w-5 h-5 text-palette-orange/10 -rotate-12" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" /><ellipse cx="12" cy="9.5" rx="3.5" ry="3" /><ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <svg className="absolute bottom-8 right-10 w-9 h-9 text-palette-orange/15 rotate-[135deg]" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" /><ellipse cx="12" cy="9.5" rx="3.5" ry="3" /><ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
        <svg className="absolute bottom-14 right-24 w-5 h-5 text-palette-orange/10 rotate-[160deg]" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="3" r="2.5" /><ellipse cx="12" cy="9.5" rx="3.5" ry="3" /><ellipse cx="12" cy="18" rx="4" ry="4" />
          <line x1="8.5" y1="8" x2="5" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="19" y2="4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="12" x2="4" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="12" x2="20" y2="13" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8" y1="18" x2="4" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="16" y1="18" x2="20" y2="21" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>

        <div className="relative px-8 py-14 md:px-16 md:py-16 text-center">
          <div className="inline-flex items-center gap-2 bg-palette-orange/10 border border-palette-orange/20 rounded-full px-4 py-1.5 mb-5">
            <Sparkles className="w-3.5 h-3.5 text-palette-orange" />
            <span className="text-xs font-semibold text-palette-orange uppercase tracking-wide">Free to start</span>
          </div>
          <h3 className="text-3xl md:text-4xl font-black text-palette-cream mb-4">
            {t('ctaTitle')}
          </h3>
          <p className="text-lg text-palette-cream/60 mb-8 max-w-md mx-auto">
            {t('ctaDescription')}
          </p>
          <Link
            href="/login"
            className="group inline-flex items-center gap-2 bg-palette-orange text-white px-8 py-3.5 rounded-xl font-bold text-lg shadow-lg shadow-palette-orange/20 hover:shadow-palette-orange/30 hover:brightness-110 transition-all"
          >
            {t('ctaButton')}
            <svg className="w-5 h-5 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </Link>
        </div>
      </div>
    </div>
  );
}
