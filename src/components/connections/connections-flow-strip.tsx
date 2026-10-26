'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { PLATFORM_BRAND, PLATFORM_ORDER } from '@/components/socials/platform-brand'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'
import { useAgo, type AiClientRow } from './ai-clients-table'
import { META_TEXT } from '@/components/ui/text-styles'

/**
 * The whole setup in one ruled row (antwork.pen "CONNECTIONS page"): your AI,
 * Antwork, your networks — the order the work goes in. Each end says whether
 * it is working: the AI by when it was last used, the networks by how many
 * are posting and how many stopped.
 */
export function ConnectionsFlowStrip({ ai, accounts }: { ai: AiClientRow[]; accounts: SocialAccount[] }) {
  const t = useTranslations('connections.flow')
  const ago = useAgo()
  const latest = ai.find((r) => r.lastActiveAt)
  const stopped = accounts.filter(
    (a) => a.tokenHealthStatus === 'needs_reconnection' || a.tokenHealthStatus === 'expired',
  ).length
  const platforms = PLATFORM_ORDER.filter((p) => accounts.some((a) => a.platform === p))

  return (
    <div className="grid border border-rule bg-white md:grid-cols-[minmax(0,1fr)_150px_minmax(0,1fr)]">
      <div className="flex items-center gap-2.5 border-b border-rule px-5 py-3.5 md:border-b-0 md:border-r">
        <span className="flex shrink-0 items-center gap-1.5">
          {ai.slice(0, 3).map((r) =>
            r.logo ? (
              <Image key={r.key} src={r.logo} alt="" width={18} height={18} className={cn('h-[18px] w-[18px] object-contain', r.invert && 'brightness-0')} unoptimized />
            ) : null,
          )}
        </span>
        <span className="flex min-w-0 flex-col gap-px">
          <span className="text-[13.5px] font-semibold text-ink">{t('ai', { count: ai.length })}</span>
          {latest && (
            <span className={cn('truncate', META_TEXT)}>
              {t('lastUsed', { client: latest.name, ago: ago(latest.lastActiveAt) ?? '' })}
            </span>
          )}
        </span>
      </div>
      <div className="flex items-center justify-center gap-2.5 border-b border-rule bg-[#FFF4EC] px-5 py-3.5 md:border-b-0 md:border-r">
        <ArrowRight className="hidden h-3.5 w-3.5 text-flame md:block" aria-hidden />
        <Image src="/logo.svg" alt="" width={20} height={20} className="h-5 w-5" />
        <span className="text-[13.5px] font-semibold text-ink">Antwork</span>
        <ArrowRight className="hidden h-3.5 w-3.5 text-flame md:block" aria-hidden />
      </div>
      <div className="flex items-center gap-2.5 px-5 py-3.5">
        <span className="flex shrink-0 items-center gap-1.5">
          {platforms.map((p) => (
            <Image key={p} src={PLATFORM_BRAND[p].logo} alt="" width={15} height={15} className="h-[15px] w-[15px] object-contain" unoptimized />
          ))}
        </span>
        <span className="flex min-w-0 flex-col gap-px">
          <span className="text-[13.5px] font-semibold text-ink">{t('networks', { count: accounts.length })}</span>
          {accounts.length > 0 && (
            <span className={cn('font-sans text-[12px]', stopped > 0 ? 'text-danger' : 'text-ink-muted')}>
              {t('health', { posting: accounts.length - stopped, stopped })}
            </span>
          )}
        </span>
      </div>
    </div>
  )
}
