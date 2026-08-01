'use client';

import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function CtaSidebar() {
  const t = useTranslations('blogPost');
  return (
    <div className="bg-[#FAF7F1] border border-[#FFD9C2] rounded-[10px] p-5 flex flex-col gap-3">
      <h3 className="font-sans font-bold text-[16px] text-[#1A1A1A] leading-[1.3] tracking-[-0.01em]">
        {t('sidebarTitle')}
      </h3>
      <p className="font-sans text-[13px] text-[#555555] leading-[1.5]">
        {t('sidebarDescription')}
      </p>
      <Link
        href="/#install"
        className="inline-flex items-center justify-center gap-2 mt-1 px-4 py-2.5 rounded-lg bg-[#FF6D1F] text-white font-sans text-[13px] font-semibold hover:bg-[#1A1A1A] transition-colors"
      >
        {t('sidebarButton')}
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}
