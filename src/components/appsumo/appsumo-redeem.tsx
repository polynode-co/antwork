'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Check, Loader2 } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context-lite'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { LIFETIME_PLANS, PAID_PLAN_NAMES, PLANS, publicPlanId } from '@/lib/billing/entitlements'

const EYEBROW = 'font-mono text-[10px] font-semibold tracking-[0.12em] text-[#8C857D] uppercase'
const FIELD =
  'w-full bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] px-[13px] py-[11px] ' +
  'font-mono text-[15px] tracking-[0.06em] text-ink placeholder:text-ink-muted uppercase transition-[border-color,box-shadow] ' +
  'focus:outline-none focus:border-ink focus:shadow-[0px_2px_0px_0px_theme(colors.lift)]'

/** The refusals `/api/appsumo/redeem` names, each with its own message. */
const ERRORS = ['invalid', 'used', 'already_yours', 'refunded', 'limit_reached', 'has_subscription', 'rate_limited'] as const

/** The lifetime tiers' names, keyed as `/api/appsumo/redeem` answers them (`pro`, not `builder`). */
const TIER_NAMES = LIFETIME_PLANS.map((plan) => [publicPlanId(plan) as string, PAID_PLAN_NAMES[plan]] as const)
const PLAN_NAMES: Record<string, string> = Object.fromEntries(TIER_NAMES)
const NEXT_PLAN: Record<string, string | undefined> = Object.fromEntries(
  TIER_NAMES.slice(0, -1).map(([id], i) => [id, TIER_NAMES[i + 1][1]])
)

/**
 * The redeem box on /appsumo (#2878). Signed out, it sends the buyer to sign
 * up or sign in and back here with the code kept (`returnUrl`). Signed in, it
 * redeems the code for this account (`POST /api/appsumo/redeem`); each code
 * raises the lifetime plan one tier, up to `PLANS.lifetime.maxCodes` (four),
 * so after one it offers the next.
 */
export function AppsumoRedeem({ initialCode }: { initialCode: string }) {
  const t = useTranslations('appsumo.redeem')
  const { user, loading } = useAuth()
  const [code, setCode] = React.useState(initialCode)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState<{ plan: string; codes: number; maxCodes: number } | null>(null)

  const returnUrl = `/appsumo${code.trim() ? `?code=${encodeURIComponent(code.trim())}` : ''}`
  const loginHref = `/login?returnUrl=${encodeURIComponent(returnUrl)}`

  const redeem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !code.trim()) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/appsumo/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ code: code.trim() }),
      })
      const body = (await res.json().catch(
        // error-reporting: log-only — an unreadable answer shows as the generic failure.
        () => null
      )) as { plan?: string; codes?: number; maxCodes?: number; code?: string } | null
      if (res.ok && body?.plan) {
        setDone({ plan: body.plan, codes: body.codes ?? 1, maxCodes: body.maxCodes ?? PLANS.lifetime.maxCodes })
        setCode('')
      } else {
        setError(body?.code && (ERRORS as readonly string[]).includes(body.code) ? body.code : 'unknown')
      }
    } catch {
      // error-reporting: log-only — the buyer's network; the route reports its own failures.
      setError('unknown')
    }
    setBusy(false)
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 font-sans text-[14px] text-ink-muted" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        {t('loading')}
      </div>
    )
  }

  if (!user) {
    return (
      <div className="flex flex-col gap-4">
        <p className="font-sans text-[15px] leading-[24px] text-ink-soft">{t('signedOut')}</p>
        <div className="flex flex-wrap gap-3">
          <Link href={loginHref} className={raisedButtonClass('primary', 'md')}>
            {t('signUp')}
          </Link>
          <Link href={loginHref} className={raisedButtonClass('neutral', 'md')}>
            {t('signIn')}
          </Link>
        </div>
        {code.trim() && <p className="font-mono text-[12px] text-ink-muted">{t('codeKept')}</p>}
      </div>
    )
  }

  const next = done ? NEXT_PLAN[done.plan] : undefined
  return (
    <div className="flex flex-col gap-5">
      {done && (
        <div className="flex items-start gap-3 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper p-4" role="status">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] bg-flame-tint">
            <Check className="h-4 w-4 text-flame" aria-hidden />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-sans text-[15px] font-semibold text-ink">
              {t('success', { plan: PLAN_NAMES[done.plan] ?? done.plan, codes: done.codes, max: done.maxCodes })}
            </p>
            <p className="font-sans text-[14px] text-ink-soft">{next ? t('nextCode', { plan: next }) : t('top')}</p>
            <Link href="/home" className={raisedButtonClass('primary', 'sm', 'mt-2 self-start')}>
              {t('openApp')}
            </Link>
          </div>
        </div>
      )}
      {(!done || next) && (
        <form onSubmit={redeem} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className={EYEBROW}>{done ? t('anotherLabel') : t('codeLabel')}</span>
            <input
              name="code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="AW-XXXX-XXXX-XXXX-XXXX"
              autoComplete="off"
              spellCheck={false}
              className={FIELD}
              maxLength={64}
            />
          </label>
          {error && (
            <p role="alert" className="font-sans text-[14px] text-danger">
              {t(`errors.${error}`, { max: PLANS.lifetime.maxCodes })}
            </p>
          )}
          <button type="submit" disabled={busy || !code.trim()} className={raisedButtonClass('primary', 'md', 'self-start')}>
            {busy ? t('working') : t('submit')}
          </button>
          <p className="font-mono text-[12px] text-ink-muted">{t('signedInAs', { email: user.email ?? '' })}</p>
        </form>
      )}
    </div>
  )
}
