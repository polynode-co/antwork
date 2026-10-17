'use client'

import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { RaisedButton } from '@/components/ui/raised-button'
import type { AccountAllowance } from '@/lib/billing/account-allowance'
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
 *
 * Every number here is owner-wide, because that is what Stripe bills on, while
 * the list directly above is one workspace. With more than one workspace those
 * two disagree on sight — six billed accounts printed over "No social accounts
 * connected yet" reads as a bug rather than as two different questions. So say
 * which one this is whenever there is more than one workspace to confuse it
 * with.
 */
export function AccountBillingBar({
  connectedCount,
  usageBilled,
  maxAccounts,
  allowance,
  workspaceCount,
  onAdd,
}: {
  /** Active accounts across the owner's workspaces — what Stripe bills on. */
  connectedCount: number
  /** False for the legacy plan-limited subscriptions, where the number is a cap
   *  rather than a price and the copy below would be a lie. */
  usageBilled: boolean
  /** The legacy cap, when there is one. */
  maxAccounts?: number | null
  /**
   * Accounts included before billing starts, for THIS user. `null` is a comp,
   * and then there is no price to state at all.
   */
  allowance: AccountAllowance
  /** How many workspaces the counts above span. One needs no explaining. */
  workspaceCount: number
  /** Omitted when the picker is already on screen — see the caller. A button
   *  whose whole effect is to scroll to something you are looking at is a dead
   *  click, and this one is styled as the primary action on the page. */
  onAdd?: () => void
}) {
  const t = useTranslations('connections.billing')

  // A comped allowance has no price to state, and every line below is a price.
  // Saying how many accounts are connected is the only true thing left.
  const comped = usageBilled && allowance === null
  const included = allowance ?? 0
  const billed = Math.max(0, connectedCount - included)
  const atCap = !usageBilled && typeof maxAccounts === 'number' && connectedCount >= maxAccounts

  const line = comped
    ? t('included', { count: connectedCount })
    : !usageBilled
      ? t('plan', { count: connectedCount, max: maxAccounts ?? included })
      : billed > 0
        ? t('over', { billed, free: included, total: billed * ACCOUNT_PRICE_USD })
        : connectedCount >= included
          ? t('atAllowance', { free: included, price: ACCOUNT_PRICE_USD })
          : t('within', {
              free: included,
              remaining: included - connectedCount,
              price: ACCOUNT_PRICE_USD,
            })

  // One muted line, not two stacked ones: both sentences are footnotes to the
  // number above them and neither earns its own row.
  const notes = [
    workspaceCount > 1 ? t('acrossWorkspaces', { count: workspaceCount }) : null,
    usageBilled && !comped ? t('billedAtRenewal') : null,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6 px-5 sm:px-[22px] py-4 bg-band border-t-[1.5px] border-ink">
      <div className="flex flex-col gap-[3px] min-w-0">
        <p className="font-sans text-[14px] font-semibold text-ink">{line}</p>
        {notes && <p className="font-sans text-[12px] text-ink-muted">{notes}</p>}
      </div>
      {onAdd && (
        <RaisedButton
          variant="primary"
          onClick={onAdd}
          disabled={atCap}
          className="shrink-0 gap-2 px-5 py-3 rounded-[4px] font-sans text-[14px] font-semibold"
        >
          {t('add')}
          <Plus className="w-[15px] h-[15px] shrink-0" />
        </RaisedButton>
      )}
    </div>
  )
}
