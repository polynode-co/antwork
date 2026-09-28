'use client'

import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/docs/copy-button'

/**
 * The code-block copy control, labelled from `docsChrome`.
 *
 * `Pre` and the endpoint bar are server components, and threading "Copy" /
 * "Copiar" through every call site is how a block ends up untranslated on the
 * Spanish page. The client side already has the catalogue, so the label is
 * read here.
 */
export function DocsCopy({ value, className }: { value: string; className?: string }) {
  const t = useTranslations('docsChrome')
  return (
    <CopyButton
      value={value}
      label={t('copy')}
      copiedLabel={t('copied')}
      className={className ?? 'text-[#8C857D] hover:text-white'}
    />
  )
}
