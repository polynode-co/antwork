'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';
import { raisedClass } from '@/components/ui/raised-button';

export function BlogCta() {
  const t = useTranslations('blogPost');

  return (
    <section className="mt-20 md:mt-24 -mx-6 md:-mx-12 lg:-mx-[72px] bg-[#17151B] px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
      <div className="max-w-[900px] mx-auto flex flex-col items-center gap-6 text-center">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-px bg-[#FF6D1F]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
            While you&apos;re here
          </span>
          <span className="w-7 h-px bg-[#FF6D1F]" />
        </div>
        <h3 className="font-playfair font-semibold text-[#FDFCF9] text-[34px] md:text-[48px] leading-[1.06] tracking-[-0.02em] max-w-[800px]">
          {t('ctaTitle')}
        </h3>
        <p className="font-sans text-[#AAAAAA] text-[15px] md:text-[16px] leading-[1.65] max-w-[560px]">
          {t('ctaDescription')}
        </p>
        <Link
          href="/#install"
          className={raisedClass(
            'primary',
            'gap-2.5 mt-3 px-7 py-3.5 font-sans text-[15px] font-semibold'
          )}
        >
          {t('ctaButton')}
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </section>
  );
}
