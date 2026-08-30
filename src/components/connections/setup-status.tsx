'use client'

import { useTranslations } from 'next-intl'
import { Check, Loader } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The two prerequisites, and whether each is met.
 *
 * Both facts were already on the page — one inside the AI panel, one inside the
 * accounts list — but only after scrolling to the step that owns it. A reader
 * arriving here for the second time wants to know what is still missing before
 * they read anything, and that is a header-level question.
 *
 * Deliberately not a progress bar: there are two items and they are not
 * sequential. You can connect accounts before an AI.
 */
export function SetupStatus({
  aiConnected,
  aiOptedOut,
  accountCount,
}: {
  aiConnected: boolean
  aiOptedOut: boolean
  accountCount: number
}) {
  const t = useTranslations('connections.setup')

  // Opting out settles the row. It is not a connection, so it does not claim
  // one, but it is an answer — and a checklist that keeps an item open after
  // the user has answered it is just wrong about what is left to do.
  const aiSettled = aiConnected || aiOptedOut

  return (
    <div className="w-full lg:w-[330px] shrink-0 flex flex-col bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="px-[14px] py-[9px] bg-band border-b-[1.5px] border-ink">
        <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t('label')}
        </span>
      </div>

      <Row
        done={aiSettled}
        label={t('ai')}
        state={aiConnected ? t('connected') : aiOptedOut ? t('notUsing') : t('waiting')}
      />
      <Row
        done={accountCount > 0}
        label={t('accounts')}
        state={t('accountsConnected', { count: accountCount })}
        last
      />
    </div>
  )
}

function Row({
  done,
  label,
  state,
  last,
}: {
  done: boolean
  label: string
  state: string
  last?: boolean
}) {
  const Icon = done ? Check : Loader

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 px-[14px] py-3',
        !last && 'border-b border-rule',
      )}
    >
      <span className="flex items-center gap-[9px] min-w-0">
        <Icon
          className={cn('w-3.5 h-3.5 shrink-0', done ? 'text-flame' : 'text-[#8C857D]')}
          aria-hidden
        />
        <span className="font-sans text-[13px] font-semibold text-ink truncate">{label}</span>
      </span>
      <span
        className={cn(
          'font-mono text-[11px] font-semibold shrink-0 tabular-nums',
          done ? 'text-flame' : 'text-ink-muted',
        )}
      >
        {state}
      </span>
    </div>
  )
}
