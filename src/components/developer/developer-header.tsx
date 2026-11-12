'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { useAuthedJson } from './use-authed-json'

export type DeveloperTab = 'keys' | 'webhooks'

/** Horizontal padding shared by the header and the body (v3 pages, Media v3). */
export const devPad = 'px-4 sm:px-6 md:px-7'

/** Mono uppercase meta: table heads, counts, section notes. */
export const monoMeta = 'font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-ink-warm'

/**
 * The Developer page's header (antwork.pen XtrIc / X8YT6): title, one line on
 * who needs it, the tab's actions, and the two tabs. API keys and Webhooks are
 * two routes (`/api-keys`, `/webhooks`), so a tab is a link, and each route
 * keeps working on its own. Each tab shows its count; the open tab passes its
 * own, and the header reads the other one.
 */
export function DeveloperHeader({
  tab,
  workspaceId,
  workspaceName,
  ownCount,
  actions,
}: {
  tab: DeveloperTab
  workspaceId: string
  workspaceName: string | null
  /** The open tab's count, already loaded by its page; null while loading. */
  ownCount: number | null
  actions?: React.ReactNode
}) {
  const t = useTranslations('developer')
  const otherCount = useOtherCount(tab, workspaceId)
  const keysCount = tab === 'keys' ? ownCount : otherCount
  const webhooksCount = tab === 'webhooks' ? ownCount : otherCount
  const where = workspaceName || t('thisWorkspace')

  const tabs = [
    { key: 'keys' as const, href: `/workspace/${workspaceId}/api-keys`, label: t('tabs.keys'), count: keysCount, scope: t('tabs.keysScope') },
    { key: 'webhooks' as const, href: `/workspace/${workspaceId}/webhooks`, label: t('tabs.webhooks'), count: webhooksCount, scope: where },
  ]

  return (
    <header className={cn(devPad, 'pt-6 md:pt-8')}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex flex-col gap-1">
          <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">{t('title')}</h1>
          <p className="font-sans text-[13px] text-ink-soft">{t('subtitle')}</p>
        </div>
        {actions && <div className="hidden md:flex items-center gap-2">{actions}</div>}
      </div>

      {/* Desktop: underlined tabs with a mono count and whose they are. */}
      <nav aria-label={t('tabs.label')} className="hidden md:flex gap-7 mt-4 border-b border-rule">
        {tabs.map(item => {
          const active = item.key === tab
          return (
            <Link
              key={item.key}
              href={item.href as never}
              aria-current={active ? 'page' : undefined}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 pb-2.5 pt-1 font-sans text-[13.5px] whitespace-nowrap transition-colors',
                active ? 'border-ink font-semibold text-ink' : 'border-transparent text-ink-soft hover:text-ink',
              )}
            >
              {item.label}
              <span className="font-mono text-[10.5px] font-normal text-ink-warm">
                {item.count ?? '·'} · {item.scope}
              </span>
            </Link>
          )
        })}
      </nav>

      {/* Phone (iX59V / CzKUQ): a two-way segmented switch. */}
      <nav aria-label={t('tabs.label')} className="md:hidden grid grid-cols-2 gap-1 mt-4 p-1 rounded-[8px] border border-rule bg-white">
        {tabs.map(item => {
          const active = item.key === tab
          return (
            <Link
              key={item.key}
              href={item.href as never}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center justify-center gap-1.5 h-8 rounded-[6px] font-sans text-[13px] transition-colors',
                active ? 'bg-band font-semibold text-ink' : 'text-ink-soft',
              )}
            >
              {item.label}
              {item.count !== null && <span className="font-mono text-[10.5px] font-normal text-ink-warm">{item.count}</span>}
            </Link>
          )
        })}
      </nav>
    </header>
  )
}

/** The count of the tab that is not open: active keys, or this workspace's webhooks. */
function useOtherCount(tab: DeveloperTab, workspaceId: string): number | null {
  const call = useAuthedJson()
  const [count, setCount] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    const url = tab === 'keys' ? `/api/workspace/${workspaceId}/webhooks` : '/api/user/api-keys'
    call(url)
      .then(data => {
        if (!live) return
        if (tab === 'keys') setCount(Array.isArray(data.webhooks) ? data.webhooks.length : null)
        else setCount(Array.isArray(data.keys) ? data.keys.filter((k: { revokedAt: string | null }) => !k.revokedAt).length : null)
      })
      // error-reporting: log-only — a count on the other tab is a nicety; that tab reports its own load failure.
      .catch(() => live && setCount(null))
    return () => {
      live = false
    }
  }, [call, tab, workspaceId])
  return count
}
