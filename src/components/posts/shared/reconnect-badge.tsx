'use client'

import { useTranslations } from 'next-intl'
import { PlugZap } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The red "Reconnect" mark on a scheduled post whose account needs
 * reconnecting (#3274): it will fail at its time unless the account is fixed.
 * Home's Up next, the Posts table and the Calendar carry it; which posts get
 * it is `reconnectBlockedPosts` (src/lib/support/broken-accounts.ts). A label,
 * not a button: the row it sits on is already a link, and the Reconnect
 * action is the "Will fail" item on Home and in Posts' Needs you.
 */
export function ReconnectBadge({ className }: { className?: string }) {
  const t = useTranslations('posts.reconnectBadge')
  return (
    <span
      title={t('hint')}
      className={cn(
        'shrink-0 inline-flex items-center gap-1 h-[18px] px-1.5 rounded-[4px] bg-danger/10 font-sans text-[11px] font-semibold leading-none text-danger whitespace-nowrap',
        className,
      )}
    >
      <PlugZap className="w-3 h-3" aria-hidden />
      {t('label')}
    </span>
  )
}
