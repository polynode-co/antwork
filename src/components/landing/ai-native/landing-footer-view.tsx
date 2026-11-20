'use client'

import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Link, usePathname } from '@/i18n/routing'
import { AsciiColony } from '@/components/landing/v5/ascii-colony'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { CookieSettingsButton } from '@/components/analytics/cookie-banner'
import { loginHrefFor } from '@/lib/connections/automate-intent'
import { FOOTER_CELL_CONTENT, type FooterCell } from './footer-cell'

type FooterLink = { label: string; href: string; external?: boolean; more?: boolean; heading?: boolean }

/** A footer link as the server derives it: a brand or platform name, which no locale translates. */
export type FooterNavLink = { name: string; href: string }

/** The derived lists, from `siteNav()` on the server (see `landing-footer.tsx`). */
export type FooterNav = {
  aiApps: FooterNavLink[]
  popularGuides: FooterNavLink[]
  codingAgents: FooterNavLink[]
  integrations: FooterNavLink[]
  networks: FooterNavLink[]
}

export type LandingFooterCta = {
  title: string
  description?: string
  /**
   * Replaces the two generic buttons. The /automate pages pass the page's own
   * connect button: "Go to app" would send a signed-in reader to Connections
   * and drop the "connect Claude to Instagram" they came for.
   */
  action?: React.ReactNode
  /** Replaces them too, seated in the grid like the generic ones. */
  cells?: FooterCell[]
  visual?: React.ReactNode
}

/**
 * The page's closing call to action opens the footer (2026-10-09, "CTA ×
 * Footer — proposal B" in antwork.pen), so a page asks once instead of ending
 * on a CTA section followed by a footer with its own buttons. A page with its
 * own closing line passes it; everything else gets the landing's.
 *
 * Client half of `LandingFooter`: it holds the auth-aware buttons, and takes
 * the source and network lists from the server so the `/automate` data stays
 * out of every page's bundle.
 */
export function LandingFooterView({ cta, nav }: { cta?: LandingFooterCta; nav: FooterNav }) {
  const t = useTranslations('aiNative.footer')
  const tHeader = useTranslations('aiNative.header')

  // Same test the header runs, deliberately: this bar sat on "Sign in" for
  // someone already signed in, while the header two thousand pixels up offered
  // "Go to app". Gating on `loading` too means the signed-out shape is what
  // renders on the server and through the auth round-trip, so the button does
  // not flip under the reader — and there is no hydration mismatch to warn
  // about.
  const { user, loading } = useAuth()
  const isAuthed = !loading && !!user
  const loginHref = loginHrefFor(usePathname())

  const named = (links: FooterNavLink[]): FooterLink[] => links.map((l) => ({ label: l.name, href: l.href }))

  // Seven columns, on the site's one model: where you post FROM (AI agents,
  // the chat apps and the agents and bots; Coding agents; Integrations, the
  // automation and messaging tools: the `/automate` hubs, split by the kind
  // each source declares), where Antwork posts TO (Networks: the `/socials`
  // hubs), and the reference pages. The derived columns come from `siteNav()`,
  // so a new source or platform lands here on its own. Split this way on
  // 2026-10-31 so no column runs far past the others; the company pages went
  // to the closing row to keep it at seven.
  const companyLinks: FooterLink[] = [
    { label: t('links.about'), href: '/about' },
    { label: t('links.blog'), href: '/blog' },
    { label: t('links.contact'), href: '/contact' },
    { label: t('links.privacy'), href: '/privacy' },
    { label: t('links.terms'), href: '/terms' },
  ]

  const navCols: { title: string; links: FooterLink[] }[] = [
    {
      title: t('sections.product'),
      links: [
        { label: t('links.howItWorks'), href: '/#how-it-works' },
        { label: t('links.pricing'), href: '/pricing' },
        { label: t('links.freeTools'), href: '/tools' },
        { label: t('links.changelog'), href: '/changelog' },
        // Every post published with Antwork, by network and day: proof the product is used.
        { label: t('links.live'), href: '/live' },
        // The local-business page (#2726): Google Business Profile, Instagram, Facebook.
        { label: t('links.forLocalBusinesses'), href: '/for/local-businesses' },
        // The creator page (#2955): YouTube Shorts, TikTok and Reels from one chat.
        { label: t('links.forCreators'), href: '/for/creators' },
        // The leaves ChatGPT cites, kept sitewide when the Guides column went.
        ...(nav.popularGuides.length > 0
          ? [{ label: t('sections.popularGuides'), href: '#popular-guides', heading: true }, ...named(nav.popularGuides)]
          : []),
      ],
    },
    {
      title: t('sections.aiApps'),
      // The index of every source, chat or not.
      links: [...named(nav.aiApps), { label: t('links.allApps'), href: '/automate', more: true }],
    },
    { title: t('sections.codingAgents'), links: named(nav.codingAgents) },
    {
      title: t('sections.integrations'),
      links: [
        ...named(nav.integrations),
        // Every source, destination and developer surface on one page: the URL
        // directory reviewers and the Zapier and n8n listings link to.
        { label: t('links.allIntegrations'), href: '/integrations', more: true },
      ],
    },
    {
      title: t('sections.networks'),
      links: [...named(nav.networks), { label: t('links.allNetworks'), href: '/socials', more: true }],
    },
    {
      title: t('sections.developers'),
      links: [
        // The index, not a page beneath it: it is the cluster's entry point.
        // `/docs/mcp` is here as well because it is the one page people arrive
        // looking for by name.
        { label: t('links.docs'), href: '/docs' },
        // The REST API pitched at developers (2026-10-13), the surface for
        // scripts, CI and agents without OAuth. It links its child,
        // /developers/social-media-api, from its own copy.
        { label: t('links.restApi'), href: '/developers' },
        { label: t('links.mcpServer'), href: '/docs/mcp' },
        { label: t('links.skills'), href: '/docs/skills' },
        { label: t('links.troubleshooting'), href: '/docs/troubleshooting' },
        {
          label: t('links.github'),
          href: 'https://github.com/polynode-co/antwork',
          external: true,
        },
      ],
    },
    // The comparisons with measured demand (DataForSEO US): the Claude
    // connectors listicle (`claude connectors` 3,600/mo, KD 13), the ChatGPT
    // plugins listicle (`chatgpt plugins` 3,600/mo, KD 7), Social media MCP
    // servers (`metricool mcp` 720-1,300/mo, `buffer mcp` 480-720/mo),
    // `linkedin mcp` 2,400/mo (KD 2), `instagram mcp` 210/mo, `buffer
    // alternatives` 390/mo (KD 1), `hootsuite alternatives` 720/mo (KD 2,
    // added 2026-11-20, #3146). Labels are the searched words alone. The
    // per-network MCP pages (X, TikTok, YouTube, Facebook, Meta, Pinterest)
    // left the footer on 2026-10-26 for the Networks column; /compare links
    // every one.
    {
      title: t('sections.compare'),
      links: [
        { label: t('links.claudeConnectorsSocial'), href: '/compare/claude-connectors-social-media' },
        { label: t('links.chatgptPluginsSocial'), href: '/compare/chatgpt-plugins-social-media' },
        { label: t('links.socialMediaMcpServers'), href: '/compare/social-media-mcp-servers' },
        { label: t('links.linkedinMcpServers'), href: '/compare/linkedin-mcp-servers' },
        { label: t('links.instagramMcpServers'), href: '/compare/instagram-mcp-servers' },
        { label: t('links.bufferAlternatives'), href: '/compare/buffer-alternatives' },
        { label: t('links.hootsuiteAlternatives'), href: '/compare/hootsuite-alternatives' },
        { label: t('links.compare'), href: '/compare', more: true },
      ],
    },
  ]

  // Every public page ends on the same dark grid footer. A page that passes
  // no button or picture gets the landing's: start, connect your AI, and the
  // ASCII colony beside the ask.
  return (
    <GridFooter
      cta={{
        title: cta?.title ?? t('ctaTitle'),
        description: cta?.description ?? t('ctaBody'),
        action: cta?.action,
        visual: cta?.visual ?? (
          <div className="flex h-[180px] items-center justify-center overflow-hidden sm:h-[300px]" aria-hidden>
            <AsciiColony className="select-none whitespace-pre text-[7px] text-flame sm:text-[10px] md:text-[11px]" />
          </div>
        ),
      }}
      cells={
        cta?.cells ?? [
          {
            key: 'start',
            content: (
              <Link href={(isAuthed ? '/home' : loginHref) as never} className={cn(FOOTER_CELL_CONTENT, 'hover:text-flame')}>
                {isAuthed ? tHeader('goToApp') : t('startFree')}
                <ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
              </Link>
            ),
          },
          {
            key: 'connect',
            content: (
              <Link href="/automate" className={FOOTER_CELL_CONTENT}>
                {t('connectAi')}
              </Link>
            ),
          },
        ]
      }
      navCols={navCols}
      company={{ title: t('sections.company'), links: companyLinks, cookieSettings: t('links.cookieSettings') }}
      copyright={t('copyright')}
      builtBy={t('builtBy')}
      signIn={{ href: isAuthed ? '/home' : loginHref, label: isAuthed ? tHeader('goToApp') : t('signIn') }}
      fallback={{ eyebrow: t('ctaEyebrow'), title: t('ctaTitle'), body: t('ctaBody') }}
    />
  )
}

/** The table's own border colour (`border-white/10`), so grid and table read as one ruling. */
const GRID_LINE = 'rgba(255,255,255,0.1)'
/** The table's header and row heights (header measured when it can be): the grid's rows carry the table's rows out to the edges. */
const HEAD_H = 52
const ROW_H = 44
const FALLBACK_COL = 200

/**
 * The faint grid behind the whole footer, edge to edge. Its columns are the
 * link table's own borders, carried outward at the nearest column's width;
 * its rows are the table's rows, carried up through the closing ask and down
 * past the table, so every line meets one of the table's.
 */
function FooterGrid({ table }: { table: React.RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDivElement>(null)
  const [grid, setGrid] = useState<{ xs: number[]; ys: number[] } | null>(null)

  useEffect(() => {
    const box = ref.current
    const nav = table.current
    if (!box || !nav) return
    const measure = () => {
      const b = box.getBoundingClientRect()
      const n = nav.getBoundingClientRect()
      // A border is the cell's last pixel, so a line one pixel wide sits at right - 1.
      const inner = new Set<number>([Math.round(n.left - b.left), Math.round(n.right - b.left) - 1])
      for (const col of Array.from(nav.children)) {
        const r = col.getBoundingClientRect()
        if (Math.abs(r.top - n.top) < 2) inner.add(Math.round(r.right - b.left) - 1)
      }
      // The table's right edge and its last column's border are a pixel apart: one line, not two.
      const sorted = [...inner].sort((x, y) => x - y).filter((x, i, all) => i === 0 || x - all[i - 1] > 2)
      const step = (d: number) => (d >= 40 ? d : FALLBACK_COL)
      const first = step(sorted[1] - sorted[0])
      const last = step(sorted[sorted.length - 1] - sorted[sorted.length - 2])
      const xs = [...sorted]
      for (let x = sorted[0] - first; x > 0; x -= first) xs.unshift(x)
      for (let x = sorted[sorted.length - 1] + last; x < b.width; x += last) xs.push(x)

      const top = Math.round(n.top - b.top)
      const head = nav.firstElementChild?.firstElementChild?.getBoundingClientRect()
      const headBorder = head ? Math.round(head.bottom - b.top) - 1 : top + HEAD_H
      // Inside the table, its own row borders: a later section's 52px header
      // breaks the 44px rhythm, so stepping by ROW_H would drift off the rows.
      const inside = new Set<number>([top])
      for (const col of Array.from(nav.children)) {
        for (const cell of Array.from(col.children)) {
          const r = cell.getBoundingClientRect()
          if (r.height >= ROW_H - 2) inside.add(Math.round(r.bottom - b.top) - 1)
        }
      }
      const rows = [...inside].sort((x, y) => x - y).filter((y, i, all) => i === 0 || y - all[i - 1] > 2)
      const bottom = Math.round(n.bottom - b.top) - 1
      const ys: number[] = []
      for (let y = top - ROW_H; y > 0; y -= ROW_H) ys.unshift(y)
      ys.push(...rows.filter((y) => y <= bottom))
      for (let y = Math.max(bottom, rows[rows.length - 1] ?? headBorder) + ROW_H; y < b.height; y += ROW_H) ys.push(y)
      setGrid({ xs, ys })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [table])

  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {grid?.xs.map((x) => (
        <span key={`x${x}`} className="absolute inset-y-0 w-px" style={{ left: x, background: GRID_LINE }} />
      ))}
      {grid?.ys.map((y) => (
        <span key={`y${y}`} className="absolute inset-x-0 h-px" style={{ top: y, background: GRID_LINE }} />
      ))}
    </div>
  )
}

/**
 * The landing's footer: dark ground ruled into cells like a spreadsheet, the
 * closing ask on the left with the product beside it, then every footer link
 * as a column of rows. Same links as the default footer, so the internal
 * linking it carries for the guides and comparisons is unchanged.
 */
function GridFooter({
  cta,
  cells,
  navCols,
  company,
  copyright,
  builtBy,
  signIn,
  fallback,
}: {
  cta?: { title: string; description?: string; action?: React.ReactNode; visual?: React.ReactNode }
  cells: FooterCell[]
  navCols: { title: string; links: FooterLink[] }[]
  company: { title: string; links: FooterLink[]; cookieSettings: string }
  copyright: string
  builtBy: string
  signIn: { href: string; label: string }
  fallback: { eyebrow: string; title: string; body: string }
}) {
  const table = useRef<HTMLElement>(null)
  const ask = useRef<HTMLDivElement>(null)
  const buttons = useRef<HTMLDivElement>(null)
  const spans = cells.map((c) => c.span ?? 1)
  const snap = useGridSnap(table, ask, buttons, spans.join(','))
  return (
    // Clipped sideways: where the table meets the viewport edge (md, no side
    // padding) its cells' hover corner marks would add a sliver of scroll.
    <footer className="relative overflow-x-clip bg-[#292824] text-[#EDEAE4]">
      <FooterGrid table={table} />
      <div className="relative">
        <div className="relative mx-auto grid w-full max-w-[1200px] items-center gap-10 px-4 py-16 md:grid-cols-2 md:px-0 md:py-20">
          <div ref={ask} className="flex flex-col gap-4">
            <h2 className="font-ibm-plex text-[32px] font-light leading-[1.12] tracking-[-0.02em] text-white md:text-[42px]">
              {cta?.title ?? fallback.title}
            </h2>
            <p className="max-w-[420px] text-[14.5px] leading-[1.55] text-[#B8B2AA]">{cta?.description ?? fallback.body}</p>
            <div ref={buttons} className="mt-3 flex h-[44px] items-stretch">
              {cta?.action ? (
                <div className="flex items-center">{cta.action}</div>
              ) : (
                cells.map((cell, i) => (
                  <div
                    key={cell.key}
                    style={snap.widths ? { width: snap.widths[i] } : undefined}
                    className={cn(CELL_HOVER, 'flex shrink-0 border-b border-r border-t border-white/10', i === 0 && 'border-l')}
                  >
                    {cell.content}
                    <CornerMark />
                  </div>
                ))
              )}
            </div>
          </div>
          {cta?.visual}
        </div>
        {/* Moves the table down until the grid's rows, carried up from it,
            land on the buttons' top and bottom edges. */}
        <div aria-hidden style={{ height: snap.pad }} />
      </div>

      <div className="relative mx-auto w-full max-w-[1200px] px-4 md:px-0">
        {/* Every link in a cell of its own, each column ruled down to the
            longest beside it, so the footer reads as one table. */}
        {/* Seven columns in one row from xl (1280px), where each is about
            170px; four from md; two on a phone, wrapping into rows. Labels
            truncate from sm up and wrap below it, so nothing scrolls sideways. */}
        <nav ref={table} className="grid grid-cols-2 bg-[#292824] border-l border-t border-white/10 md:grid-cols-4 xl:grid-cols-[1.39fr_1fr_1fr_1.07fr_1.1fr_1.17fr_1.28fr]">
          {navCols.map((col) => (
            // Seven columns: the last sits alone on a phone (two across) and
            // one short on a tablet (four across), so below xl it spans two.
            <div key={col.title} className="flex min-w-0 flex-col border-r border-white/10 last:col-span-2 xl:last:col-span-1">
              <span className="flex h-[52px] items-center border-b border-white/10 bg-white/[0.05] px-4 font-mono text-[10.5px] font-semibold uppercase tracking-[1.6px] text-[#A8A29A]">
                {col.title}
              </span>
              {col.links.map((link) => (
                <GridLink key={`${link.href}:${link.label}`} link={link} />
              ))}
              {/* A shorter column's leftover height, ruled like its rows, so every
                  column in a grid row ends flush at any width (on a phone the
                  two columns side by side rarely have the same length). */}
              <span
                aria-hidden
                className="flex-1"
                style={{
                  backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${ROW_H - 1}px, ${GRID_LINE} ${ROW_H - 1}px ${ROW_H}px)`,
                }}
              />
            </div>
          ))}
        </nav>

        {/* The closing row of the table: bordered like its cells and one row
            tall from lg up, so the background grid runs around it instead of
            through the copyright and the avatar. It carries the company pages,
            which no longer have a column. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-x border-b border-white/10 bg-[#292824] px-4 py-3 lg:h-[44px] lg:flex-nowrap lg:py-0">
          <span className="w-full text-[12px] text-[#8C857D] sm:w-auto">{copyright}</span>
          <Link
            href={'/about' as never}
            className="group flex items-center gap-2 text-[12.5px] text-[#B8B2AA] transition-colors hover:text-white"
          >
            <Image src="/profile-croped.jpg" alt="" width={20} height={20} className="h-5 w-5 rounded-full object-cover object-top" />
            {builtBy}
          </Link>
          <nav aria-label={company.title} className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {company.links.map((link) => (
              <Link
                key={link.href}
                href={link.href as never}
                className="text-[12.5px] text-[#B8B2AA] transition-colors hover:text-white"
              >
                {link.label}
              </Link>
            ))}
            <CookieSettingsButton
              label={company.cookieSettings}
              className="cursor-pointer text-[12.5px] text-[#B8B2AA] transition-colors hover:text-white"
            />
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <LanguageSwitcher tone="dark" />
            <Link
              href={signIn.href as never}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/20 px-3 py-1 text-[12.5px] font-semibold text-white transition-colors hover:border-white"
            >
              {signIn.label}
              <ArrowRight className="h-3 w-3" aria-hidden />
            </Link>
          </div>
        </div>
      </div>
    </footer>
  )
}

/**
 * Seats the closing ask's buttons in the grid. The grid's rows above the table
 * are the table's own, carried up in ROW_H steps, so they used to cut through
 * the buttons wherever the ask's height left them. This measures where the
 * buttons fall, adds the space under the ask that puts a row line on their top
 * edge (the row is ROW_H tall, so the next line is their bottom), and sizes
 * each button to the table columns beneath it, when the columns fit the ask.
 */
function useGridSnap(
  table: React.RefObject<HTMLElement | null>,
  ask: React.RefObject<HTMLElement | null>,
  buttons: React.RefObject<HTMLElement | null>,
  /** Columns each cell spans, comma-joined so the effect re-runs on a change, not on every render. */
  spanKey: string
) {
  const [snap, setSnap] = useState<{ pad: number; widths: number[] | null }>({ pad: 0, widths: null })
  const padRef = useRef(0)

  useEffect(() => {
    const nav = table.current
    const box = ask.current
    const row = buttons.current
    if (!nav || !box || !row) return
    const measure = () => {
      const n = nav.getBoundingClientRect()
      const r = row.getBoundingClientRect()
      // The distance as it would be without the spacer this hook added.
      const gap = n.top - padRef.current - r.top
      const pad = Math.round(((ROW_H - (gap % ROW_H)) % ROW_H + ROW_H) % ROW_H)
      // Only the table's first row of columns: on a phone it wraps into more rows.
      const cols = Array.from(nav.children)
        .map((c) => c.getBoundingClientRect())
        .filter((c) => Math.abs(c.top - n.top) < 2)
        .map((c) => c.width)
      const spans = spanKey.split(',').map(Number)
      const widths: number[] = []
      let at = 0
      for (const span of spans) {
        const run = cols.slice(at, at + span)
        widths.push(Math.round(run.reduce((sum, w) => sum + w, 0)))
        at += span
      }
      const fits = at <= cols.length && widths.reduce((sum, w) => sum + w, 0) <= box.getBoundingClientRect().width
      const sized = fits ? widths : null
      padRef.current = pad
      setSnap((prev) =>
        prev.pad === pad && String(prev.widths) === String(sized) ? prev : { pad, widths: sized }
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(nav)
    observer.observe(box)
    return () => observer.disconnect()
  }, [table, ask, buttons, spanKey])

  return snap
}

/**
 * The hover from the reference: the cell lifts, takes a light outline and a
 * small square at its bottom-right corner.
 */
const CELL_HOVER =
  'group relative transition-colors hover:bg-white/[0.06] hover:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.55)] focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.8)]'

function CornerMark() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -bottom-[3px] -right-[3px] z-10 h-[6px] w-[6px] bg-white/70 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
    />
  )
}

function GridLink({ link }: { link: FooterLink }) {
  // A sub-list's label: a row of its own, so the table keeps one ruling.
  if (link.heading) {
    return (
      <span className="flex h-[44px] items-end border-b border-white/10 px-4 pb-2 font-mono text-[10px] font-semibold uppercase tracking-[1.4px] text-[#8C857D]">
        <span className="truncate">{link.label}</span>
      </span>
    )
  }
  const cls = cn(
    CELL_HOVER,
    'flex h-[44px] items-center gap-2 border-b border-white/10 px-3 text-[12.5px] sm:px-4 sm:text-[13.5px]',
    link.more ? 'font-semibold text-flame' : 'text-[#EDEAE4]'
  )
  const inner = (
    <>
      {/* One line at every width, so each row is 44px and the columns side by
          side stay ruled together; a phone gets a smaller size to fit. */}
      <span className="min-w-0 flex-1 truncate leading-[1.3]">{link.label}</span>
      <ArrowUpRight
        aria-hidden
        className="h-3.5 w-3.5 shrink-0 text-white/70 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      />
      <CornerMark />
    </>
  )
  if (link.external) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={cls} title={link.label}>
        {inner}
      </a>
    )
  }
  return (
    <Link href={link.href as never} className={cls} title={link.label}>
      {inner}
    </Link>
  )
}
