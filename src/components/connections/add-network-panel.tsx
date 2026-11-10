'use client'

import { useMemo, useState, type ReactNode } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Plus, Search } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { PLATFORM_BRAND, PLATFORM_ORDER, type SocialPlatform } from '@/components/socials/platform-brand'
import { displayHandle } from '@/lib/platforms/display-handle'
import { NETWORK_GUIDE } from '@/components/connections/network-guide'
import type { SocialAccount } from '@/types/database'

/**
 * "Add a network", as antwork.pen "Connections v2 · C (two-pane)" draws it:
 * every network on the left with how many of its accounts are connected, the
 * selected one on the right with its connect button, what it needs and the
 * steps before connecting.
 *
 * Replaced a grid of connect chips with a list of requirements under it. The
 * requirement is what decides whether a connect works (see `NETWORK_GUIDE`),
 * and under the chips it read as small print; here it sits next to the button.
 *
 * The connect itself is the caller's: `onConnect` is the same start the chips
 * made, with the plan, price and Instagram checks in front of it. A network
 * that already has accounts connects again here, which is how a second
 * profile on it is added.
 *
 * Under `md` the panes stack: the list becomes a two-column grid above the
 * detail, so a phone still sees every network and its logo without a dropdown.
 */
export function AddNetworkPanel({
  accounts,
  selected,
  onSelect,
  onConnect,
  limitReached,
  isComingSoon,
  platforms = PLATFORM_ORDER,
  notice,
  belowConnect,
}: {
  /** This workspace's active accounts: the counts and handles per network. */
  accounts: SocialAccount[]
  selected: SocialPlatform
  onSelect: (platform: SocialPlatform) => void
  onConnect: (platform: SocialPlatform) => void
  /** The legacy plan's account limit: every connect button is disabled. */
  limitReached: boolean
  isComingSoon: (platform: SocialPlatform) => boolean
  /**
   * The networks this user is offered, in `PLATFORM_ORDER`. A gated one
   * (`platforms/gated.ts`) is left out for anyone not allowed to use it:
   * absent from the list and the search count, not shown as coming soon.
   */
  platforms?: readonly SocialPlatform[]
  /** Shown in the detail pane under its head (the Instagram account check). */
  notice?: ReactNode
  /** Right under the Connect button's row (Instagram's second sign-in choice). */
  belowConnect?: ReactNode
}) {
  const t = useTranslations('socials.addNetwork')
  const tGuide = useTranslations('socials.networkGuide')
  const tPlatforms = useTranslations('socials.platforms')
  const tSections = useTranslations('socials.sections')
  const [query, setQuery] = useState('')

  const byPlatform = useMemo(() => {
    const map = new Map<string, SocialAccount[]>()
    for (const account of accounts) {
      map.set(account.platform, [...(map.get(account.platform) ?? []), account])
    }
    return map
  }, [accounts])

  const q = query.trim().toLowerCase()
  const visible = q
    ? platforms.filter((p) => PLATFORM_BRAND[p].name.toLowerCase().includes(q))
    : platforms

  const brand = PLATFORM_BRAND[selected]
  const guide = NETWORK_GUIDE[selected]
  const connected = byPlatform.get(selected) ?? []
  const comingSoon = isComingSoon(selected)
  // `displayHandle`: a Business Profile location has none, so its name.
  const handles = connected.map((a) => {
    const handle = displayHandle(a)?.replace(/^@/, '')
    return handle ? `@${handle}` : a.accountName
  })
  const guideIsInternal = guide.guideHref?.startsWith('/')

  return (
    <div className="border border-rule bg-white md:flex">
      {/* Network list */}
      <div className="bg-band border-b border-rule md:border-b-0 md:border-r md:w-[290px] md:shrink-0">
        <div className="flex flex-col gap-2.5 px-4 pt-4 pb-3">
          <p className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-ink-soft">
            [{t('label')}]
          </p>
          <label className="flex items-center gap-2 border border-rule bg-white px-2.5 py-[7px] focus-within:border-ink">
            <Search className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('search', { count: platforms.length })}
              aria-label={t('search', { count: platforms.length })}
              className="w-full min-w-0 bg-transparent font-sans text-[12.5px] text-ink placeholder:text-[#9A958A] outline-none"
            />
          </label>
        </div>
        <ul className="grid grid-cols-2 md:flex md:flex-col gap-0.5 px-2 pb-3" aria-label={t('pick')}>
          {visible.map((platform) => {
            const count = byPlatform.get(platform)?.length ?? 0
            const active = platform === selected
            return (
              <li key={platform}>
                <button
                  type="button"
                  onClick={() => onSelect(platform)}
                  aria-pressed={active}
                  className={cn(
                    'w-full h-[38px] flex items-center gap-2.5 px-2.5 text-left border-l-2 transition-colors',
                    active ? 'bg-white border-flame' : 'border-transparent hover:bg-white/70'
                  )}
                >
                  <Image
                    src={PLATFORM_BRAND[platform].logo}
                    alt=""
                    width={18}
                    height={18}
                    className="object-contain w-[18px] h-[18px] shrink-0"
                    unoptimized
                  />
                  <span className="flex-1 min-w-0 truncate font-sans text-[13px] text-ink">
                    {PLATFORM_BRAND[platform].name}
                  </span>
                  {isComingSoon(platform) ? (
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-muted">
                      {tPlatforms('comingSoon')}
                    </span>
                  ) : count > 0 ? (
                    <span className="flex items-center gap-1.5 shrink-0" aria-label={t('connectedCount', { count })}>
                      <span className="w-1.5 h-1.5 rounded-full bg-[#2E9E52]" />
                      <span className="font-mono text-[10.5px] text-[#1F7A3D] tabular-nums">{count}</span>
                    </span>
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-rule-strong shrink-0" aria-hidden />
                  )}
                </button>
              </li>
            )
          })}
          {visible.length === 0 && (
            <li className="col-span-2 px-2.5 py-2 font-sans text-[12.5px] text-ink-soft">
              {t('noMatch', { query: query.trim() })}
            </li>
          )}
        </ul>
      </div>

      {/* Selected network */}
      <div className="flex-1 min-w-0 flex flex-col gap-[26px] px-5 py-6 sm:px-9 sm:pt-7 sm:pb-8">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <span className="w-[52px] h-[52px] shrink-0 flex items-center justify-center border border-rule bg-white">
              <Image src={brand.logo} alt="" width={26} height={26} className="object-contain w-[26px] h-[26px]" unoptimized />
            </span>
            <div className="flex flex-col gap-1 min-w-0">
              <h3 className="font-ibm-plex text-[26px] font-light leading-[1.1] text-ink">{brand.name}</h3>
              {connected.length > 0 ? (
                <p className="font-mono text-[11px] text-[#1F7A3D] truncate">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#2E9E52] mr-1.5 align-middle" />
                  {[t('connectedCount', { count: connected.length }), handles.join(', ')].filter(Boolean).join(' · ')}
                </p>
              ) : (
                <p className="font-mono text-[11px] text-ink-muted">{t('notConnected')}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onConnect(selected)}
            disabled={limitReached || comingSoon}
            title={comingSoon ? tPlatforms('comingSoonDescription') : limitReached ? tPlatforms('accountLimitReached') : undefined}
            className="inline-flex items-center justify-center gap-2 shrink-0 bg-flame px-4 py-2.5 font-sans text-[13.5px] font-semibold text-white hover:bg-[#FF8A4C] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-flame"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
            {comingSoon ? tPlatforms('comingSoon') : t('connect', { name: brand.name })}
          </button>
        </div>

        {belowConnect}

        {notice}

        <div className="flex flex-col gap-1.5 bg-flame-tint border-l-2 border-flame px-[18px] py-3.5">
          <p className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-[#C2410C]">[{t('whatItNeeds')}]</p>
          <p className="font-sans text-[15px] font-semibold leading-[1.4] text-ink">{tGuide(`${selected}.need`)}</p>
          <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">
            {comingSoon ? tPlatforms('comingSoonDescription') : tGuide(`${selected}.needBody`)}
          </p>
        </div>

        <div className="flex flex-col gap-3.5">
          <p className="font-mono text-[10.5px] tracking-[0.14em] uppercase text-ink-soft">[{t('beforeYouConnect')}]</p>
          <ol className="flex flex-col gap-3.5">
            {Array.from({ length: guide.steps }, (_, i) => i + 1).map((n) => (
              <li key={n} className="flex gap-3.5">
                <span className="w-6 h-6 shrink-0 flex items-center justify-center border border-rule font-mono text-[11px] text-ink">
                  {n}
                </span>
                <span className="flex flex-col gap-[3px] pt-0.5 min-w-0">
                  <span className="font-sans text-[13.5px] font-semibold text-ink">
                    {/* Keys are `step1Title` … `step3Title`; `NETWORK_GUIDE` holds the count. */}
                    {tGuide(`${selected}.step${n}Title` as `${SocialPlatform}.step1Title`)}
                  </span>
                  <span className="font-sans text-[13px] leading-[1.55] text-ink-soft">
                    {tGuide(`${selected}.step${n}Body` as `${SocialPlatform}.step1Body`)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6 border-t border-rule pt-4 mt-auto">
          <p className="flex-1 font-sans text-[12.5px] text-ink-soft">{tSections('addHint')}</p>
          {guide.guideHref &&
            (guideIsInternal ? (
              <Link
                href={guide.guideHref}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-1.5 font-sans text-[12.5px] text-[#C2410C] hover:underline underline-offset-2"
              >
                {tGuide(`${selected}.guide` as 'instagram.guide')}
                <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden />
              </Link>
            ) : (
              <a
                href={guide.guideHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-sans text-[12.5px] text-[#C2410C] hover:underline underline-offset-2"
              >
                {tGuide(`${selected}.guide` as 'instagram.guide')}
                <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden />
              </a>
            ))}
        </div>
      </div>
    </div>
  )
}
