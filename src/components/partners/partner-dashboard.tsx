'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Check, Copy } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'

interface Totals {
  currency: string
  earned: number
  pending: number
  payable: number
  paid: number
}

interface PartnerFigures {
  link: string
  code: string
  clicks: number
  signups: number
  payingCustomers: number
  totals: Totals[]
}

type State = { kind: 'loading' } | { kind: 'ready'; figures: PartnerFigures } | { kind: 'not_partner' } | { kind: 'error' }

const EYEBROW = 'font-mono text-[10px] font-semibold tracking-[0.12em] text-[#8C857D] uppercase'

function CopyField({ label, value, copy, copied }: { label: string; value: string; copy: string; copied: string }) {
  const [done, setDone] = React.useState(false)
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setDone(true)
      window.setTimeout(() => setDone(false), 2000)
    } catch {
      // error-reporting: log-only — the value stays on screen to copy by hand.
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className={EYEBROW}>{label}</span>
      <div className="flex items-center gap-2">
        <input
          readOnly
          value={value}
          aria-label={label}
          onFocus={(e) => e.currentTarget.select()}
          className="min-w-0 flex-1 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band px-3 py-2 font-mono text-[12.5px] text-ink"
        />
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1.5 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper px-3 py-2 font-sans text-[13px] text-ink hover:border-ink"
        >
          {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {done ? copied : copy}
        </button>
      </div>
    </div>
  )
}

/**
 * The partner page (#3401): the partner's link and code, the counts behind
 * them and what they have earned, per currency. Counts only, no customer is
 * named (`/api/user/partner`). Anyone who is no partner gets a pointer to the
 * program instead.
 */
export function PartnerDashboard() {
  const t = useTranslations('partnerPage')
  const locale = useLocale()
  const { user } = useAuth()
  const [state, setState] = React.useState<State>({ kind: 'loading' })

  React.useEffect(() => {
    if (!user) return
    let live = true
    ;(async () => {
      try {
        const response = await fetch('/api/user/partner', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        })
        if (!live) return
        if (response.status === 404) setState({ kind: 'not_partner' })
        else if (response.ok) setState({ kind: 'ready', figures: (await response.json()) as PartnerFigures })
        else setState({ kind: 'error' })
      } catch {
        // error-reporting: log-only — a dropped connection; the route reports its own failures.
        if (live) setState({ kind: 'error' })
      }
    })()
    return () => {
      live = false
    }
  }, [user])

  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() }).format(amount / 100)

  if (state.kind === 'loading') return <BrandedLoading />

  return (
    <div className="min-h-screen bg-[#FDFCF9]">
      <header className="flex items-center justify-between px-4 sm:px-8 py-5">
        <span className="font-ibm-plex text-[16px] font-bold text-ink">antwork</span>
        <Link href="/home" className="inline-flex items-center gap-1.5 font-sans text-[13px] text-ink-muted hover:text-ink">
          {t('goToApp')}
          <ArrowRight className="h-[13px] w-[13px]" aria-hidden />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-8 px-4 sm:px-8 pb-16 pt-4">
        <div className="flex flex-col gap-2">
          <h1 className="font-ibm-plex text-[30px] font-bold leading-[36px] text-ink">{t('title')}</h1>
          {state.kind === 'ready' ? <p className="font-sans text-[15px] leading-[24px] text-ink-soft">{t('intro')}</p> : null}
        </div>

        {state.kind === 'not_partner' ? (
          <div className="flex flex-col gap-3 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band p-6">
            <p className="font-sans text-[15px] text-ink">{t('notPartner')}</p>
            <Link href="/partners" className="font-sans text-[14px] text-ink underline underline-offset-2">
              {t('aboutProgram')}
            </Link>
          </div>
        ) : null}

        {state.kind === 'error' ? <p className="font-sans text-[15px] text-ink">{t('error')}</p> : null}

        {state.kind === 'ready' ? (
          <>
            <section className="grid grid-cols-1 gap-4 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper p-6 md:grid-cols-2">
              <CopyField label={t('link')} value={state.figures.link} copy={t('copy')} copied={t('copied')} />
              <CopyField label={t('code')} value={state.figures.code} copy={t('copy')} copied={t('copied')} />
            </section>

            <section className="grid grid-cols-3 gap-3">
              {(
                [
                  ['clicks', state.figures.clicks],
                  ['signups', state.figures.signups],
                  ['paying', state.figures.payingCustomers],
                ] as const
              ).map(([key, value]) => (
                <div key={key} className="flex flex-col gap-1 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper p-4">
                  <span className={EYEBROW}>{t(`stats.${key}`)}</span>
                  <span className="font-ibm-plex text-[26px] font-bold text-ink">{value.toLocaleString(locale)}</span>
                </div>
              ))}
            </section>

            <section className="flex flex-col gap-3">
              <h2 className="font-ibm-plex text-[20px] font-bold text-ink">{t('money.title')}</h2>
              {state.figures.totals.length === 0 ? (
                <p className="font-sans text-[14px] text-ink-muted">{t('nothingYet')}</p>
              ) : (
                <div className="overflow-x-auto rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper">
                  <table className="w-full text-left font-sans text-[14px] text-ink">
                    <thead>
                      <tr className="border-b border-[#D8D3C9]">
                        {(['currency', 'earned', 'pending', 'payable', 'paid'] as const).map((key) => (
                          <th key={key} scope="col" className={`${EYEBROW} px-4 py-3`}>
                            {t(`money.${key}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {state.figures.totals.map((row) => (
                        <tr key={row.currency} className="border-b border-[#EEEAE2] last:border-0">
                          <td className="px-4 py-3 font-mono text-[12px] uppercase">{row.currency}</td>
                          <td className="px-4 py-3">{money(row.earned, row.currency)}</td>
                          <td className="px-4 py-3">{money(row.pending, row.currency)}</td>
                          <td className="px-4 py-3 font-semibold">{money(row.payable, row.currency)}</td>
                          <td className="px-4 py-3">{money(row.paid, row.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="font-sans text-[13px] leading-[20px] text-ink-muted">{t('moneyNote')}</p>
            </section>
          </>
        ) : null}
      </main>
    </div>
  )
}
