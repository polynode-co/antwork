'use client'

import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { RaisedButton } from '@/components/ui/raised-button'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'

/**
 * What the next account costs, stated on the page rather than on a Stripe form.
 *
 * Per-account pricing has no "you have hit your limit" moment — connecting a
 * ninth account is allowed, it just costs five dollars. That makes the price the
 * only thing standing between a click and a charge, so it belongs where someone
 * cannot miss it: a strip across the bottom of the accounts step, in view
 * whenever the picker is.
 *
 * The picker chips used to carry the price individually. Eight copies of "$5/mo"
 * said it more times and less clearly than one sentence does.
 */
export function AccountBillingBar({
  connectedCount,
  usageBilled,
  maxAccounts,
  onAdd,
}: {
  /** Active accounts across the owner's workspaces — what Stripe bills on. */
  connectedCount: number
  /** False for the legacy plan-limited subscriptions, where the number is a cap
   *  rather than a price and the copy below would be a lie. */
  usageBilled: boolean
  /** The legacy cap, when there is one. */
  maxAccounts?: number | null
  onAdd: () => void
}) {
  const t = useTranslations('connections.billing')

  const billed = Math.max(0, connectedCount - FREE_ACCOUNT_ALLOWANCE)
  const atCap = !usageBilled && typeof maxAccounts === 'number' && connectedCount >= maxAccounts

  const line = !usageBilled
    ? t('plan', { count: connectedCount, max: maxAccounts ?? FREE_ACCOUNT_ALLOWANCE })
    : billed > 0
      ? t('over', { billed, free: FREE_ACCOUNT_ALLOWANCE, total: billed * ACCOUNT_PRICE_USD })
      : connectedCount >= FREE_ACCOUNT_ALLOWANCE
        ? t('atAllowance', { free: FREE_ACCOUNT_ALLOWANCE, price: ACCOUNT_PRICE_USD })
        : t('within', {
            free: FREE_ACCOUNT_ALLOWANCE,
            remaining: FREE_ACCOUNT_ALLOWANCE - connectedCount,
            price: ACCOUNT_PRICE_USD,
          })

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6 px-5 sm:px-[22px] py-4 bg-band border-t-[1.5px] border-ink">
      <div className="flex flex-col gap-[3px] min-w-0">
        <p className="font-sans text-[14px] font-semibold text-ink">{line}</p>
        {usageBilled && (
          <p className="font-sans text-[12px] text-ink-muted">{t('prorated')}</p>
        )}
      </div>
      <RaisedButton
        variant="primary"
        onClick={onAdd}
        disabled={atCap}
        className="shrink-0 gap-2 px-5 py-3 rounded-[4px] font-sans text-[14px] font-semibold"
      >
        {t('add')}
        <Plus className="w-[15px] h-[15px] shrink-0" />
      </RaisedButton>
    </div>
  )
}
