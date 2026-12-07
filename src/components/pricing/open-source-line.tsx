import { useTranslations } from 'next-intl'
import { ArrowUpRight } from 'lucide-react'
import { SELF_HOSTING_URL } from '@/lib/repository'

/**
 * One line under the plans on `/pricing` and the homepage's pricing section:
 * Antwork is open source (AGPL-3.0) and can be self-hosted, linking to the
 * README's "Running it yourself". The hosted plans stay the main path; this is
 * a link, not a block.
 *
 * No `'use client'`: it renders on the server under the homepage and inside
 * the client `/pricing` page, whose scope carries `aiNative.pricingPage`.
 */
export function OpenSourceLine({ className }: { className?: string }) {
  const t = useTranslations('aiNative.pricingPage.openSource')
  return (
    <p className={`text-center text-[13px] text-ink-soft ${className ?? ''}`}>
      {t('line')}{' '}
      <a
        href={SELF_HOSTING_URL}
        target="_blank"
        rel="noopener"
        className="inline-flex items-center gap-0.5 font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:text-flame hover:decoration-flame"
      >
        {t('link')}
        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
      </a>
    </p>
  )
}
