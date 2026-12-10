import { useTranslations } from 'next-intl'
import { ArrowRight, Server } from 'lucide-react'
import { TrackedRepoLink } from '@/components/open-source/tracked-repo-link'
import { cn } from '@/lib/utils'

/**
 * The dashed "Self-host it for free" note under the plans on `/pricing` and
 * the homepage's pricing section (antwork.pen "OS 6 · Pricing"): Antwork is
 * open source (AGPL-3.0) and runs on your own servers, linking to the
 * self-hosting guide. A note, not a plan: the hosted plans stay the main path.
 *
 * No `'use client'`: it renders on the server under the homepage and inside
 * the client `/pricing` page, whose scope carries `aiNative.pricingPage`.
 */
export function SelfHostNote({ className }: { className?: string }) {
  const t = useTranslations('aiNative.pricingPage.openSource')
  return (
    <p
      className={cn(
        'mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 border border-dashed border-[#CFC9BF] px-[18px] py-3 text-center text-[13px] leading-[1.5] text-ink-soft',
        className
      )}
    >
      <Server className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden />
      <span>
        <strong className="font-semibold text-ink">{t('title')}</strong> {t('body')}{' '}
        <TrackedRepoLink
          href="/docs/self-hosting"
          internal
          location="pricing_note"
          target="guide"
          className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-ink hover:text-flame"
        >
          {t('link')}
          <ArrowRight className="h-3 w-3" aria-hidden />
        </TrackedRepoLink>
      </span>
      {/* A self-hosted instance still signs in through the listed connector. */}
      <span className="basis-full">
        {t('connector')}{' '}
        <TrackedRepoLink
          href="/docs/self-hosting#connect-your-instance"
          internal
          location="pricing_note"
          target="guide"
          className="whitespace-nowrap font-semibold text-ink hover:text-flame"
        >
          {t('connectorLink')}
        </TrackedRepoLink>
      </span>
    </p>
  )
}
