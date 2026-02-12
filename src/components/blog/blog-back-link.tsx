'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';

export function BlogBackLink() {
  const t = useTranslations('blogPost');

  return (
    <Link
      href="/blog"
      className="inline-flex items-center text-palette-orange hover:underline mb-8"
    >
      {t('backToBlog')}
    </Link>
  );
}
