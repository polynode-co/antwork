'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Check, ChevronRight, Loader2, Plus, Search, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { PLATFORM_BRAND, PLATFORM_ORDER, byConnectOrder, type SocialPlatform } from '@/components/socials/platform-brand'
import { flatButtonClass } from '@/components/ui/flat-button'
import { displayHandle } from '@/lib/platforms/display-handle'
import { NETWORK_GUIDE } from '@/components/connections/network-guide'
import { revealInScroller } from '@/lib/reveal-in-scroller'
import { SwappedText } from '@/components/ui/swapped-text'
import type { SocialAccount } from '@/types/database'

/**
 * "Add a network", the open state: antwork.pen "Connections v3 · other states"
 * [A] (frame lidk8), opened in place of the chip row (`NetworkChips`) from a
 * chip, "All networks" or the page's Connect an account. Drawn as
 * "Connections v2 · C (two-pane)" drew it:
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
 *
 * A tap on a network always answers (#3380): the selected network's head and
 * Connect button are brought on screen when they are not (the stacked layout
 * puts them under the list), and the Connect button flashes when the tap
 * changed nothing else, as a tap on the network already selected does.
 * Before, that tap did nothing visible and people tapped it again.
 */
export function AddNetworkPanel({
  accounts,
  selected,
  onSelect,
  onConnect,
  connecting = false,
  limitReached,
  isComingSoon,
  platforms = PLATFORM_ORDER,
  notice,
  belowConnect,
  onClose,
}: {
  /** This workspace's active accounts: the counts and handles per network. */
  accounts: SocialAccount[]
  selected: SocialPlatform
  onSelect: (platform: SocialPlatform) => void
  onConnect: (platform: SocialPlatform) => void
  /**
   * The selected network's connect is on its way to the provider's page: the
   * button is disabled with a spinner until the redirect (#3198).
   */
  connecting?: boolean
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
  /** Folds the panel back to the chip row. Absent while it is the only way in (no accounts yet). */
  onClose?: () => void
}) {
  const t = useTranslations('socials.addNetwork')
  const tGuide = useTranslations('socials.networkGuide')
  const tConnectGuide = useTranslations('socials.connectGuide')
  const tPlatforms = useTranslations('socials.platforms')
  const tSections = useTranslations('socials.sections')
  const [query, setQuery] = useState('')
  // The detail pane's head: the scroll target of a tap on a network.
  const headRef = useRef<HTMLDivElement | null>(null)
  // Non-zero while the Connect button flashes; a new value on every such tap,
  // so a repeated tap also changes the page.
  const [flash, setFlash] = useState(0)
  const flashTimer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    },
    []
  )

  const pick = (platform: SocialPlatform) => {
    onSelect(platform)
    const moved = headRef.current ? revealInScroller(headRef.current) : false
    if (platform !== selected && !moved) return
    setFlash((n) => n + 1)
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => {
      setFlash(0)
      flashTimer.current = null
    }, 900)
  }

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
    <div className="relative rounded-[6px] border border-rule bg-white overflow-hidden md:flex">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="absolute top-3 right-3 z-10 flex items-center justify-center w-7 h-7 rounded-[6px] text-ink-soft hover:bg-band hover:text-ink"
        >
          <X className="w-4 h-4" aria-hidden />
        </button>
      )}
      {/* Network list */}
      <div className="bg-band border-b border-rule md:border-b-0 md:border-r md:w-[290px] md:shrink-0">
        <div className="flex flex-col gap-2.5 px-4 pt-4 pb-3">
          <label className="flex items-center gap-2 rounded-[6px] border border-rule bg-white px-2.5 py-[7px] focus-within:border-ink">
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
                  onClick={() => pick(platform)}
                  aria-pressed={active}
                  className={cn(
                    'w-full h-[36px] flex items-center gap-2.5 px-2.5 rounded-[6px] text-left transition-colors',
                    active ? 'bg-white ring-1 ring-inset ring-rule' : 'hover:bg-white/70'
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
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#1F7A3D] shrink-0 tabular-nums">
                      {t('connectedCount', { count })}
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
          {visible.length === 0 && (
            <li className="col-span-2 px-2.5 py-2 font-sans text-[12.5px] text-ink-soft">
              <SwappedText>{t('noMatch', { query: query.trim() })}</SwappedText>
            </li>
          )}
        </ul>
      </div>

      {/* Selected network. Keyed by it, so another pick draws the pane anew:
          on a page the browser translated, React's updates to the text in
          place never showed, and the Connect button kept naming the network
          picked before while starting the one picked now. */}
      <div key={selected} className="flex-1 min-w-0 flex flex-col gap-6 px-5 py-6 sm:px-8 sm:pt-7 sm:pb-8">
        <div ref={headRef} className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <Image src={brand.logo} alt="" width={26} height={26} className="object-contain w-[26px] h-[26px] shrink-0" unoptimized />
            <div className="flex flex-col gap-1 min-w-0">
              <h3 className="font-ibm-plex text-[22px] font-light leading-[1.1] text-ink">{brand.name}</h3>
              {connected.length > 0 ? (
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#1F7A3D] truncate">
                  <SwappedText>
                    {[t('connectedCount', { count: connected.length }), handles.join(', ')].filter(Boolean).join(' · ')}
                  </SwappedText>
                </p>
              ) : (
                <p className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted">{t('notConnected')}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onConnect(selected)}
            disabled={limitReached || comingSoon || connecting}
            aria-busy={connecting || undefined}
            data-flash={flash || undefined}
            title={comingSoon ? tPlatforms('comingSoonDescription') : limitReached ? tPlatforms('accountLimitReached') : undefined}
            className={flatButtonClass(
              'primary',
              'sm',
              cn(
                'shrink-0',
                onClose && 'sm:mr-8',
                connecting && 'disabled:opacity-80 disabled:cursor-wait',
                flash > 0 && 'ring-2 ring-flame ring-offset-2 ring-offset-white'
              )
            )}
          >
            {connecting ? (
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" strokeWidth={2.25} aria-hidden />
            ) : (
              <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2.25} aria-hidden />
            )}
            <SwappedText>
              {comingSoon
                ? tPlatforms('comingSoon')
                : connecting
                  ? t('connecting', { name: brand.name })
                  : t('connect', { name: brand.name })}
            </SwappedText>
          </button>
        </div>

        {/* A disabled Connect says why next to it: its tooltip never opens on
            touch, and people rage-clicked it (#2903). */}
        {(comingSoon || limitReached) && (
          <p role="status" className="-mt-3 font-sans text-[12.5px] leading-[1.45] text-ink-soft sm:text-right">
            {comingSoon ? tPlatforms('comingSoonDescription') : tPlatforms('accountLimitReached')}
          </p>
        )}

        {/* Instagram and Facebook stop connects on their own screens, so their
            troubleshooting guide sits right under the button, not in the
            footer (#188). */}
        {guide.troubleHref && !comingSoon && (
          <p className="-mt-3 font-sans text-[12.5px] leading-[1.45] text-ink-soft sm:text-right">
            {tConnectGuide('trouble')}{' '}
            <Link
              href={guide.troubleHref}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 text-[#C2410C] hover:underline underline-offset-2"
            >
              {tConnectGuide('readGuide')}
              <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden />
            </Link>
          </p>
        )}

        {belowConnect}

        {notice}

        <div className="flex flex-col gap-1.5 border-b border-rule pb-5">
          <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft">{t('whatItNeeds')}</p>
          <p className="font-sans text-[15px] font-semibold leading-[1.4] text-ink">{tGuide(`${selected}.need`)}</p>
          <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">
            {comingSoon ? tPlatforms('comingSoonDescription') : tGuide(`${selected}.needBody`)}
          </p>
        </div>

        <div className="flex flex-col gap-3.5">
          <p className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft">{t('beforeYouConnect')}</p>
          <ol className="flex flex-col gap-3.5">
            {Array.from({ length: guide.steps }, (_, i) => i + 1).map((n) => (
              <li key={n} className="flex gap-3.5">
                <span className="w-5 shrink-0 pt-0.5 font-mono text-[11px] text-[#C2410C] tabular-nums">
                  {String(n).padStart(2, '0')}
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

/**
 * "Add a network", folded: one chip per network this user can connect, with
 * its real logo and name (antwork.pen a9ILvN). Every network, connected or
 * not: a connected one shows a check and how many accounts it has, and a
 * click still connects another. Ordered by `CONNECT_CHIP_ORDER`. A chip
 * opens `AddNetworkPanel` on that network, where its
 * requirements sit next to the Connect button; "All networks" opens it on the
 * first one this workspace lacks.
 */
export function NetworkChips({
  accounts,
  platforms,
  onPick,
  onAll,
  isComingSoon,
}: {
  accounts: SocialAccount[]
  /** The networks this user is offered (gated ones only where `canUsePlatform` allows). */
  platforms: readonly SocialPlatform[]
  onPick: (platform: SocialPlatform) => void
  onAll: () => void
  isComingSoon: (platform: SocialPlatform) => boolean
}) {
  const t = useTranslations('socials.addNetwork')
  const tPlatforms = useTranslations('socials.platforms')
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const a of accounts) map.set(a.platform, (map.get(a.platform) ?? 0) + 1)
    return map
  }, [accounts])

  return (
    <ul className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2" aria-label={t('label')}>
      {byConnectOrder(platforms).map((platform) => {
        const count = counts.get(platform) ?? 0
        const soon = isComingSoon(platform)
        const brand = PLATFORM_BRAND[platform]
        return (
          <li key={platform} className="min-w-0">
            <button
              type="button"
              onClick={() => onPick(platform)}
              title={
                soon
                  ? tPlatforms('comingSoonDescription')
                  : count > 0
                    ? t('chipConnected', { name: brand.name, count })
                    : t('connect', { name: brand.name })
              }
              className={flatButtonClass('neutral', 'sm', cn('w-full sm:w-auto justify-start sm:justify-center', soon && 'text-ink-muted'))}
            >
              <Image src={brand.logo} alt="" width={15} height={15} className="object-contain w-[15px] h-[15px] shrink-0" unoptimized />
              <span className="truncate">{platform === 'google_business' ? t('googleBusinessShort') : brand.name}</span>
              {count > 0 && (
                <span className="ml-0.5 inline-flex items-center gap-0.5 font-mono text-[10.5px] text-[#1F7A3D] tabular-nums">
                  <Check className="w-3 h-3" strokeWidth={2.5} aria-hidden />
                  {count}
                </span>
              )}
            </button>
          </li>
        )
      })}
      <li className="col-span-2 sm:col-span-1">
        <button type="button" onClick={onAll} className={flatButtonClass('neutral', 'sm', 'w-full sm:w-auto')}>
          <Search className="w-3.5 h-3.5 text-ink-soft" aria-hidden />
          {t('allNetworks')}
          <ChevronRight className="w-3.5 h-3.5 text-ink-soft" aria-hidden />
        </button>
      </li>
    </ul>
  )
}
