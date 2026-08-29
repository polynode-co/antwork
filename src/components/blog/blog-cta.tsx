'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';
import { raisedClass } from '@/components/ui/raised-button';

export function BlogCta() {
  const t = useTranslations('blogPost');

  return (
    <section className="mt-20 md:mt-24 -mx-6 md:-mx-12 lg:-mx-[72px] bg-ink px-6 md:px-12 lg:px-[72px] py-20 md:py-24">
      <div className="max-w-[900px] mx-auto flex flex-col items-center gap-6 text-center">
        <h3 className="font-sans font-bold text-paper text-[30px] md:text-[40px] leading-[1.1] tracking-[-0.025em] max-w-[800px] whitespace-pre-line">
          {t('ctaTitle')}
        </h3>
        <p className="font-sans text-[#A8A29B] text-[15px] md:text-[16px] leading-[1.65] max-w-[560px]">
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
