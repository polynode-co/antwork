'use client';

import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { raisedCardClass, raisedClass } from '@/components/ui/raised-button';

/**
 * The one lifted surface in the article column, because it holds the one
 * action. Was a rounded cream box with a `#FFD9C2` border and a plain rounded
 * orange button — two shapes and a tint that exist nowhere else on the site.
 */
export function CtaSidebar() {
  const t = useTranslations('blogPost');
  return (
    <div className={raisedCardClass('flex flex-col gap-3 p-5')}>
      <h3 className="font-sans font-bold text-[16px] text-ink leading-[1.3] tracking-[-0.01em]">
        {t('sidebarTitle')}
      </h3>
      <p className="font-sans text-[13px] text-ink-soft leading-[1.5]">
        {t('sidebarDescription')}
      </p>
      <Link
        href="/#install"
        className={raisedClass(
          'primary',
          'justify-center gap-2 mt-1 px-4 py-2.5 font-sans text-[13px] font-semibold'
        )}
      >
        {t('sidebarButton')}
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}
