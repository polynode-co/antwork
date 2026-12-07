'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { BookOpen, ChevronDown, Code, LifeBuoy, Plug, Sparkles, type LucideIcon } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { SiteNavLink, SiteNavSourceGroup } from '@/lib/site-nav'

/**
 * The header's three menus (AI agents, Networks, Docs), desktop panels and
 * phone accordions, as drawn in antwork.pen (`twQvT`, `z1jAa`, `LgmZ5`,
 * `q4dox`). The lists arrive as props from the server half
 * (`landing-header.tsx`); only the Docs links are typed here, because they are
 * pages of this site rather than hubs that land on their own.
 */

/** What the server hands the client header: names, hrefs and logo paths. */
export interface HeaderNav {
  sourceGroups: SiteNavSourceGroup[]
  networks: SiteNavLink[]
}

export type MenuId = 'agents' | 'networks' | 'docs'

/** The same five pages as the footer's Developers column. */
const DOCS_LINKS: ReadonlyArray<{ key: string; href: string; Icon: LucideIcon }> = [
  { key: 'documentation', href: '/docs', Icon: BookOpen },
  { key: 'restApi', href: '/developers', Icon: Code },
  { key: 'mcpServer', href: '/docs/mcp', Icon: Plug },
  { key: 'skills', href: '/docs/skills', Icon: Sparkles },
  { key: 'troubleshooting', href: '/docs/troubleshooting', Icon: LifeBuoy },
]

const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-flame focus-visible:ring-offset-2'
const eyebrowClass = 'font-mono text-[10px] font-semibold uppercase tracking-[1.4px] text-ink-warm'

function Logo({ src, size = 18 }: { src?: string; size?: number }) {
  if (!src) return <span aria-hidden className="shrink-0" style={{ width: size, height: size }} />
  return (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      unoptimized
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  )
}

// ── Desktop ─────────────────────────────────────────────────────────────────

/** Panel link: 18px mark, 14px label, 7px/8px padding (the frames' "Link ·" rows). */
function PanelLink({ href, children, onNavigate }: { href: string; children: React.ReactNode; onNavigate: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        'flex items-center gap-2.5 rounded-[4px] px-2 py-[7px] font-sans text-[14px] text-ink transition-colors hover:bg-band',
        focusRing
      )}
    >
      {children}
    </Link>
  )
}

function PanelFooter({ href, label, onNavigate }: { href: string; label: string; onNavigate: () => void }) {
  return (
    <div className="flex items-center justify-between border-t border-rule-strong bg-band px-6 py-3">
      <Link
        href={href}
        onClick={onNavigate}
        className={cn('rounded-[2px] font-sans text-[14px] font-semibold text-flame hover:underline', focusRing)}
      >
        {label} <span aria-hidden>→</span>
      </Link>
      <span className="font-mono text-[11px] text-ink-warm">{href}</span>
    </div>
  )
}

function Eyebrow({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('px-2 pb-1', className)}>
      <span className={eyebrowClass}>{children}</span>
    </div>
  )
}

export function DesktopMenuPanel({ menu, nav, onNavigate }: { menu: MenuId; nav: HeaderNav; onNavigate: () => void }) {
  const t = useTranslations('aiNative.header.menu')

  if (menu === 'agents') {
    return (
      <div className="w-[880px]">
        <div className="flex gap-2 px-4 pt-[22px] pb-[18px]">
          {nav.sourceGroups.map((group) => (
            <div key={group.id} className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Eyebrow>{t(`groups.${group.id}`)}</Eyebrow>
              {group.links.map((link) => (
                <PanelLink key={link.href} href={link.href} onNavigate={onNavigate}>
                  <Logo src={link.logo} />
                  {link.name}
                </PanelLink>
              ))}
            </div>
          ))}
        </div>
        <PanelFooter href="/automate" label={t('allAgents')} onNavigate={onNavigate} />
      </div>
    )
  }

  if (menu === 'networks') {
    // Three columns, filled top to bottom, as the frame orders them.
    const rows = Math.ceil(nav.networks.length / 3)
    return (
      <div className="w-[560px]">
        <div className="flex flex-col gap-1.5 px-4 pt-[22px] pb-[18px]">
          <Eyebrow>{t('groups.networks')}</Eyebrow>
          <div
            className="grid grid-flow-col grid-cols-3 gap-x-2 gap-y-0.5"
            style={{ gridTemplateRows: `repeat(${rows}, auto)` }}
          >
            {nav.networks.map((link) => (
              <PanelLink key={link.href} href={link.href} onNavigate={onNavigate}>
                <Logo src={link.logo} />
                {link.name}
              </PanelLink>
            ))}
          </div>
        </div>
        <PanelFooter href="/socials" label={t('allNetworks')} onNavigate={onNavigate} />
      </div>
    )
  }

  return (
    <div className="w-[300px]">
      <div className="flex flex-col gap-0.5 px-4 pt-[22px] pb-[18px]">
        <Eyebrow className="pb-2">{t('groups.developers')}</Eyebrow>
        {DOCS_LINKS.map(({ key, href, Icon }) => (
          <PanelLink key={href} href={href} onNavigate={onNavigate}>
            <Icon aria-hidden className="h-4 w-4 shrink-0 text-ink-warm" />
            {t(`docs.${key}`)}
          </PanelLink>
        ))}
      </div>
    </div>
  )
}

/** Where a panel's left edge sits relative to its nav item, as drawn (32-34px). */
const PANEL_OFFSET = 33
/** How long the pointer may be away (crossing to the panel, say) before it closes. */
const CLOSE_DELAY_MS = 150

/**
 * One nav item with a menu.
 *
 * The label stays a link to the menu's index page (/automate, /socials,
 * /docs), so a click does what it did before the menus existed. Hovering
 * opens the panel; the chevron is its own button for keyboard and touch, with
 * `aria-expanded` and `aria-controls`. ArrowDown on either opens the panel and
 * moves focus into it; Escape (handled by the header) closes it.
 */
export function DesktopMenuItem({
  id,
  href,
  label,
  current,
  scrolled,
  open,
  setOpen,
  toggleLabel,
  children,
}: {
  id: MenuId
  href: string
  label: string
  current: boolean
  scrolled: boolean
  open: boolean
  setOpen: (open: boolean) => void
  toggleLabel: string
  children: React.ReactNode
}) {
  const wrapperRef = React.useRef<HTMLDivElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const panelId = `header-menu-${id}`

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }
  React.useEffect(() => cancelClose, [])

  // Place the panel: 33px in from the item, but never past the header column,
  // so the wide AI agents panel shifts left as the frame shows it.
  React.useLayoutEffect(() => {
    const item = wrapperRef.current
    const panel = panelRef.current
    const column = item?.closest<HTMLElement>('[data-header-column]')
    if (!open || !item || !panel || !column) return
    const itemLeft = item.getBoundingClientRect().left
    const bounds = column.getBoundingClientRect()
    const left = Math.max(bounds.left - itemLeft, Math.min(PANEL_OFFSET, bounds.right - itemLeft - panel.offsetWidth))
    panel.style.left = `${left}px`
  }, [open])

  const focusFirstLink = () =>
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('a')?.focus())

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      focusFirstLink()
    }
  }

  const highlighted = open || current
  const size = scrolled ? 'xl:whitespace-nowrap py-1.5 text-[13px]' : 'xl:whitespace-nowrap py-2 text-[14px]'

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return
        cancelClose()
        setOpen(true)
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return
        cancelClose()
        closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS)
      }}
      onBlur={(e) => {
        // Only when focus demonstrably moved elsewhere: a click inside the
        // panel can blur with no related target, and closing then would eat
        // the click.
        const next = e.relatedTarget as Node | null
        if (open && next && !wrapperRef.current?.contains(next)) setOpen(false)
      }}
    >
      <div
        className={cn(
          'flex items-center rounded-[4px] font-sans transition-colors',
          highlighted ? 'bg-flame-tint text-ink font-semibold' : 'text-ink-soft hover:bg-band hover:text-ink'
        )}
      >
        <Link
          href={href}
          aria-current={current ? 'page' : undefined}
          onKeyDown={onKeyDown}
          className={cn('rounded-[4px]', scrolled ? 'pl-[11px]' : 'pl-[13px]', size, focusRing)}
        >
          {label}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={toggleLabel}
          onClick={() => setOpen(!open)}
          onKeyDown={onKeyDown}
          className={cn(
            'flex items-center self-stretch rounded-[4px] pl-[5px]',
            scrolled ? 'pr-[11px]' : 'pr-[13px]',
            focusRing
          )}
        >
          <ChevronDown
            aria-hidden
            className={cn(
              'h-3.5 w-3.5 transition-transform duration-150',
              open ? 'rotate-180 text-ink' : 'text-ink-warm'
            )}
          />
        </button>
      </div>

      {/* The 14px above the panel is part of it, so the pointer can cross
          from the item without the panel closing under it. */}
      <div ref={panelRef} id={panelId} hidden={!open} className="absolute top-full z-50 pt-[14px]">
        <div className="overflow-hidden rounded-[4px] border-[1.5px] border-ink bg-paper shadow-[0_4px_0_0_theme(colors.lift)]">
          {children}
        </div>
      </div>
    </div>
  )
}

// ── Phone ───────────────────────────────────────────────────────────────────

function AccordionLink({ href, children, onNavigate }: { href: string; children: React.ReactNode; onNavigate: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn('flex min-w-0 items-center gap-[9px] rounded-[2px] py-2 font-sans text-[14.5px] text-ink', focusRing)}
    >
      {children}
    </Link>
  )
}

function AccordionGroup({ eyebrow, children }: { eyebrow: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={eyebrowClass}>{eyebrow}</span>
      <div className="grid grid-cols-2 gap-x-2">{children}</div>
    </div>
  )
}

function AccordionAll({ href, label, onNavigate }: { href: string; label: string; onNavigate: () => void }) {
  return (
    <div className="border-t border-rule-strong pt-2.5">
      <Link
        href={href}
        onClick={onNavigate}
        className={cn('rounded-[2px] font-sans text-[14.5px] font-semibold text-flame', focusRing)}
      >
        {label} <span aria-hidden>→</span>
      </Link>
    </div>
  )
}

/** One phone-menu row that opens its group in place (`q4dox`). */
export function MobileMenuAccordion({
  id,
  label,
  current,
  open,
  onToggle,
  nav,
  onNavigate,
}: {
  id: MenuId
  label: string
  current: boolean
  open: boolean
  onToggle: () => void
  nav: HeaderNav
  onNavigate: () => void
}) {
  const t = useTranslations('aiNative.header.menu')
  const panelId = `header-accordion-${id}`

  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          'flex w-full items-center justify-between gap-3 px-3 py-3.5 font-sans text-[16px] text-ink transition-colors',
          open
            ? 'rounded-t-[4px] border border-rule bg-flame-tint font-semibold'
            : cn('rounded-[4px] border-b border-rule', current && 'font-semibold'),
          focusRing
        )}
      >
        {label}
        <ChevronDown
          aria-hidden
          className={cn('h-[15px] w-[15px] shrink-0 transition-transform', open ? 'rotate-180 text-flame' : 'text-ink-warm')}
        />
      </button>
      <div
        id={panelId}
        hidden={!open}
        className="rounded-b-[4px] border-b border-l-2 border-rule bg-band px-3 pt-3 pb-4"
      >
        <div className="flex flex-col gap-4">
          {id === 'agents' && (
            <>
              {nav.sourceGroups.map((group) => (
                <AccordionGroup key={group.id} eyebrow={t(`groups.${group.id}`)}>
                  {group.links.map((link) => (
                    <AccordionLink key={link.href} href={link.href} onNavigate={onNavigate}>
                      <Logo src={link.logo} />
                      <span className="truncate">{link.name}</span>
                    </AccordionLink>
                  ))}
                </AccordionGroup>
              ))}
              <AccordionAll href="/automate" label={t('allAgents')} onNavigate={onNavigate} />
            </>
          )}
          {id === 'networks' && (
            <>
              <AccordionGroup eyebrow={t('groups.networks')}>
                {nav.networks.map((link) => (
                  <AccordionLink key={link.href} href={link.href} onNavigate={onNavigate}>
                    <Logo src={link.logo} />
                    <span className="truncate">{link.name}</span>
                  </AccordionLink>
                ))}
              </AccordionGroup>
              <AccordionAll href="/socials" label={t('allNetworks')} onNavigate={onNavigate} />
            </>
          )}
          {id === 'docs' && (
            <AccordionGroup eyebrow={t('groups.developers')}>
              {DOCS_LINKS.map(({ key, href, Icon }) => (
                <AccordionLink key={href} href={href} onNavigate={onNavigate}>
                  <Icon aria-hidden className="h-4 w-4 shrink-0 text-ink-warm" />
                  <span className="truncate">{t(`docs.${key}`)}</span>
                </AccordionLink>
              ))}
            </AccordionGroup>
          )}
        </div>
      </div>
    </div>
  )
}
