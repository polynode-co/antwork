'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'

/**
 * What one more account costs, said before the platform's sign-in
 * (antwork.pen "CONNECTIONS — the paid-account modal").
 *
 * Opened by the connect strip only when the next account is past this user's
 * allowance; inside it, a connect goes straight to the platform. The price used
 * to sit on every chip; it is said here instead, once, at the moment it is true.
 *
 * Two states, because the server does two different things
 * (`provisionPaidAccount`):
 *
 * - `paying` (already billed for accounts past the allowance): the callback
 *   adds a seat to the live subscription with no checkout at all, so this is
 *   the only place the user agrees to the new total before it is charged.
 * - not paying yet: the callback parks the account and the connections page
 *   opens `PaywallDialog`, whose button goes to Checkout. This says the price
 *   before the platform's login, not after it — in prd a user went through
 *   Facebook's whole login before learning the account cost money.
 */
export function NextAccountDialog({
  open,
  onOpenChange,
  platform,
  paying,
  connectedCount,
  allowance,
  price,
  onContinue,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  platform: SocialPlatform | null
  /** Already billed for accounts past the allowance (a live subscription). */
  paying: boolean
  /** Owner-wide billable accounts, the number Stripe bills on. */
  connectedCount: number
  /** This user's allowance (the billing helper's, not the constant). */
  allowance: number
  price: number
  onContinue: () => void
}) {
  const t = useTranslations('socials.nextAccount')
  if (!platform) return null
  const brand = PLATFORM_BRAND[platform]
  const next = connectedCount + 1
  const billedNow = Math.max(0, connectedCount - allowance)
  const now = billedNow * price
  const after = (billedNow + 1) * price

  const rows: { label: string; value: string; strong?: boolean; free?: boolean }[] = paying
    ? [
        { label: t('nowRow', { count: connectedCount }), value: t('perMonth', { amount: now }) },
        { label: t('withRow', { platform: brand.name, count: next }), value: t('perMonth', { amount: after }), strong: true },
      ]
    : [
        { label: t('freeRow', { count: allowance }), value: t('free'), free: true },
        { label: brand.name, value: t('perMonth', { amount: price }) },
        { label: t('fromToday'), value: t('perMonth', { amount: price }), strong: true },
      ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[460px] gap-0 overflow-hidden rounded-none border-0 border-t-[3px] border-flame p-0">
        <div className="flex flex-col gap-3.5 px-7 pb-5 pt-7">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center border border-rule">
              <Image src={brand.logo} alt="" width={20} height={20} className="h-5 w-5 object-contain" unoptimized />
            </span>
            <span className="font-mono text-[10.5px] tracking-[0.14em] text-[#C2410C]">
              [{t('eyebrow', { count: next })}]
            </span>
          </div>
          <DialogTitle className="font-ibm-plex text-[24px] font-light leading-[1.2] tracking-[-0.01em] text-ink">
            {paying
              ? t('titlePaying', { platform: brand.name, price })
              : t('titleFirst', { free: allowance, platform: brand.name, count: next })}
          </DialogTitle>
          <DialogDescription className="text-[14px] leading-[1.5] text-ink-soft">
            {paying ? t('bodyPaying') : t('bodyFirst', { free: allowance, price })}
          </DialogDescription>
          <dl className="flex flex-col border-t border-rule">
            {rows.map((r) => (
              <div key={r.label} className="flex justify-between gap-4 border-b border-rule py-2.5">
                <dt className={r.strong ? 'text-[13.5px] font-semibold text-ink' : 'text-[13.5px] text-ink-soft'}>{r.label}</dt>
                <dd className={`font-mono text-[12.5px] tabular-nums ${r.free ? 'text-[#C2410C]' : 'text-ink'} ${r.strong ? 'font-bold' : ''}`}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
          {!paying && <p className="font-mono text-[11px] text-[#8C857D]">{t('nextStepFirst', { platform: brand.name })}</p>}
        </div>
        <div className="flex items-center gap-3 border-t border-rule bg-band px-7 py-4">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-[13.5px] text-ink-soft hover:text-ink"
          >
            {t('notNow')}
          </button>
          <button
            type="button"
            onClick={onContinue}
            className="ml-auto inline-flex items-center gap-2 bg-flame px-4 py-[11px] text-[14px] font-semibold text-ink hover:bg-[#FF8A4C]"
          >
            {paying ? t('ctaPaying') : t('ctaFirst', { platform: brand.name })}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
