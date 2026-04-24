'use client';

import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import { Link } from '@/i18n/routing';

export function BlogBackLink() {
  const t = useTranslations('blogPost');

  return (
    <Link
      href="/blog"
      className="inline-flex items-center gap-2 font-sans text-[13px] text-[#777777] hover:text-[#FF6D1F] transition-colors"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      {t('backToBlog')}
    </Link>
  );
}
