'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';

export function BlogCta() {
  const t = useTranslations('blogPost');

  return (
    <div className="mt-16 border-t border-[#1a1a1a]">
      <div className="flex flex-col items-center text-center py-16 gap-5">
        <h3 className="text-2xl md:text-[28px] font-bold text-white">
          {t('ctaTitle')}
        </h3>
        <p className="text-sm text-[#555555] max-w-md">
          {t('ctaDescription')}
        </p>
        <Link
          href="/login"
          className="inline-flex items-center gap-2 bg-palette-orange text-[#0A0A0A] px-7 py-3 rounded-lg font-semibold text-sm hover:bg-palette-orange/90 transition-colors"
        >
          {t('ctaButton')}
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
