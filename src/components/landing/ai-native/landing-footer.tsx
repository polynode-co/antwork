'use client'

import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Link, usePathname } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { AntyRunner } from '@/components/landing/ai-native/anty-runner'
import { loginHrefFor } from '@/lib/connections/automate-intent'

type FooterLink = { label: string; href: string; external?: boolean; more?: boolean }

type Chip = {
  label: string
  href: string
  logo: string
  /**
   * How the mark is knocked back. `gray` desaturates and keeps the internal
   * contrast; `ink-strong` is for marks that are white on transparency —
   * grayscale leaves those white and they vanish on the cream, so they have to
   * be flattened to ink to be visible at all.
   */
  tone?: 'gray' | 'ink-strong'
}

function NavLink({ link }: { link: FooterLink }) {
  // Wraps rather than `whitespace-nowrap`: the guide labels ("Post to
  // Instagram from ChatGPT") are wider than half a phone, and unwrapped they ran
  // under the neighbouring column.
  const cls = link.more
    ? 'inline-flex items-center gap-1 font-sans text-[14px] leading-[20px] font-semibold text-flame hover:text-ink transition-colors'
    : 'font-sans text-[14px] leading-[20px] text-ink-soft hover:text-ink transition-colors text-pretty'
  if (link.external) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={cls}>
        {link.label} <span aria-hidden="true">↗</span>
      </a>
    )
  }
  return (
    <Link href={link.href as never} className={cls}>
      {link.label}
      {link.more && <ArrowRight aria-hidden="true" className="w-3.5 h-3.5" strokeWidth={2.5} />}
    </Link>
  )
}

/**
 * One cell of the "works with" rows.
 *
 * The canvas draws these as plain labels, with the agents carrying text
 * initials because the frame had no logo assets. They are links here, and they
 * carry the real marks: these rows replaced the platform and agent link
 * columns, and those were the site's route into /socials/* and /automate/*.
 * Rendering them as inert chips would have quietly deleted that.
 */
function WorksWithChip({ chip }: { chip: Chip }) {
  return (
    <Link
      href={chip.href as never}
      className="min-w-0 flex items-center justify-center gap-[7px] px-[6px] py-[10px] rounded-[4px] border border-[#D8D3C9] bg-paper hover:border-ink transition-colors"
    >
      <Image
        src={chip.logo}
        alt=""
        width={15}
        height={15}
        className={`w-[15px] h-[15px] shrink-0 object-contain ${
          chip.tone === 'ink-strong' ? 'brightness-0' : ''
        }`}
      />
      <span className="font-sans text-[12px] text-ink-soft truncate">{chip.label}</span>
    </Link>
  )
}

const SECTION_HEAD =
  'font-mono text-[10px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]'

/**
 * The page's closing call to action now opens the footer (2026-10-09, "CTA ×
 * Footer — proposal B" in antwork.pen), so a page asks once instead of ending
 * on a CTA section followed by a footer with its own buttons. A page with its
 * own closing line passes it; everything else gets the landing's.
 */
export function LandingFooter({
  cta,
  variant = 'default',
}: {
  /**
   * `grid` is the landing's footer ("Landing — agentic scheduler" in
   * antwork.pen, after ColdIQ's): dark, on a faint grid, the closing ask beside
   * a picture of the product, and the same links as a table.
   */
  variant?: 'default' | 'grid'
  /**
   * `action` replaces the two generic buttons. The /automate pages pass the
   * page's own connect button: "Go to app" would send a signed-in reader to
   * Connections and drop the "connect Claude to Instagram" they came for.
   */
  cta?: { title: string; description?: string; action?: React.ReactNode; visual?: React.ReactNode }
} = {}) {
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

  // Six columns from the 2026-10-09 design ("Footer - Desktop v2" /
  // "Footer - Mobile v2" in antwork.pen). `wide` columns span both mobile
  // columns: the guide labels do not fit half a phone, and Company would
  // otherwise sit alone in a half-empty row.
  const navCols: { title: string; links: FooterLink[]; wide?: boolean }[] = [
    {
      title: t('sections.product'),
      links: [
        { label: t('links.howItWorks'), href: '/#how-it-works' },
        // The landing's feature grid, not a /features index — there isn't one,
        // and the six feature pages each carry inbound links elsewhere.
        { label: t('sections.features'), href: '/#features' },
        { label: t('links.pricing'), href: '/pricing' },
        { label: t('links.freeTools'), href: '/tools' },
        // The free tool with the demand: the per-platform best-time pages
        // answer ~158K/mo of searches (DataForSEO US) and were two clicks deep.
        { label: t('links.bestTimeToPost'), href: '/tools/best-time-to-post' },
        { label: t('links.changelog'), href: '/changelog' },
      ],
    },
    {
      title: t('sections.solutions'),
      links: [
        { label: t('links.solutions.agencies'), href: '/solutions/agencies' },
        { label: t('links.solutions.businesses'), href: '/solutions/businesses' },
        { label: t('links.solutions.contentCreators'), href: '/solutions/content-creators' },
      ],
    },
    // The `/automate` leaves, labelled with the H1 each page carries ("Post to
    // <platform> from <app>"), then the cluster index. Sitewide on purpose:
    // these are the pages with measured search demand behind them
    // (AUTOMATION_LEAF_PAGES). Hardcoded for the same bundle reason as the
    // agent chips; automation-linking.test.ts fails if this list and the leaf
    // list drift apart, and pins the index link.
    {
      title: t('sections.guides'),
      wide: true,
      links: [
        { label: t('links.guides.claudeLinkedin'), href: '/automate/claude/linkedin' },
        { label: t('links.guides.claudeInstagram'), href: '/automate/claude/instagram' },
        { label: t('links.guides.claudeFacebook'), href: '/automate/claude/facebook' },
        { label: t('links.guides.claudeTiktok'), href: '/automate/claude/tiktok' },
        { label: t('links.guides.claudeYoutube'), href: '/automate/claude/youtube' },
        { label: t('links.guides.claudeX'), href: '/automate/claude/x' },
        { label: t('links.guides.chatgptLinkedin'), href: '/automate/chatgpt/linkedin' },
        { label: t('links.guides.chatgptInstagram'), href: '/automate/chatgpt/instagram' },
        { label: t('links.guides.chatgptX'), href: '/automate/chatgpt/x' },
        { label: t('links.guides.chatgptFacebook'), href: '/automate/chatgpt/facebook' },
        { label: t('links.allApps'), href: '/automate', more: true },
      ],
    },
    {
      title: t('sections.developers'),
      links: [
        // The index, not a page beneath it: it is the cluster's entry point.
        // `/docs/mcp` is here as well because it is the one page people arrive
        // looking for by name.
        { label: t('links.docs'), href: '/docs' },
        // The REST API pitched at developers (2026-10-13): kept, not removed,
        // as the surface for scripts, CI and agents without OAuth.
        { label: t('links.developersApi'), href: '/developers' },
        { label: t('links.mcpServer'), href: '/docs/mcp' },
        { label: t('links.skills'), href: '/docs/skills' },
        { label: t('links.troubleshooting'), href: '/docs/mcp/troubleshooting' },
        {
          label: t('links.github'),
          href: 'https://github.com/polynode-co/antwork-skills',
          external: true,
        },
      ],
    },
    // Its own column: these sat under Company, which they are not. The three
    // by name are the comparisons with measured demand: `linkedin mcp`
    // 2,400/mo (KD 2), `hootsuite alternatives` 880/mo (KD 20), `buffer
    // alternatives` 390/mo (KD 1), DataForSEO US, 2026-10-05. Social media MCP
    // servers covers `metricool mcp` 720-1,300/mo and `buffer mcp` 480-720/mo
    // (2026-10-10), the vendor terms AI assistants answer from listicles.
    // Instagram MCP servers: `instagram mcp` 210/mo on Google India (480 in
    // Aug 2026), DataForSEO 2026-10-12.
    // Added 2026-10-13 (DataForSEO, US): the Claude connectors listicle
    // (`claude connectors` 3,600/mo, KD 13; `best claude connectors` 390/mo,
    // KD 5), the ChatGPT plugins listicle (`chatgpt plugins` 3,600/mo in Aug
    // 2026, KD 7, after OpenAI renamed apps to plugins in July), YouTube MCP servers (`youtube mcp`
    // 320/mo + `youtube mcp server` 140/mo, KD 4-5) and Facebook MCP servers
    // (`facebook mcp` 260/mo, 590/mo since May 2026).
    // Added 2026-10-21 (DataForSEO, US): X MCP servers (`x mcp` 390/mo, KD 11,
    // plus `twitter mcp` 210/mo) and TikTok MCP servers (`tiktok mcp` 210/mo,
    // KD 17), the two platform MCP queries with volume and no page of ours.
    {
      title: t('sections.compare'),
      links: [
        { label: t('links.compare'), href: '/compare' },
        { label: t('links.claudeConnectorsSocial'), href: '/compare/claude-connectors-social-media' },
        { label: t('links.chatgptPluginsSocial'), href: '/compare/chatgpt-plugins-social-media' },
        { label: t('links.linkedinMcpServers'), href: '/compare/linkedin-mcp-servers' },
        { label: t('links.xMcpServers'), href: '/compare/x-mcp-servers' },
        { label: t('links.tiktokMcpServers'), href: '/compare/tiktok-mcp-servers' },
        { label: t('links.instagramMcpServers'), href: '/compare/instagram-mcp-servers' },
        { label: t('links.youtubeMcpServers'), href: '/compare/youtube-mcp-servers' },
        { label: t('links.pinterestMcpServers'), href: '/compare/pinterest-mcp-servers' },
        { label: t('links.facebookMcpServers'), href: '/compare/facebook-mcp-servers' },
        { label: t('links.socialMediaMcpServers'), href: '/compare/social-media-mcp-servers' },
        { label: t('links.hootsuiteAlternatives'), href: '/compare/hootsuite-alternatives' },
        { label: t('links.bufferAlternatives'), href: '/compare/buffer-alternatives' },
      ],
    },
    {
      title: t('sections.company'),
      wide: true,
      links: [
        { label: t('links.about'), href: '/about' },
        { label: t('links.blog'), href: '/blog' },
        { label: t('links.contact'), href: '/contact' },
        { label: t('links.privacy'), href: '/privacy' },
        { label: t('links.terms'), href: '/terms' },
      ],
    },
  ]

  // Hardcoded rather than derived from MCP_CLIENTS, so the automate data stays
  // out of every page's bundle for a handful of links; automation-linking.test.ts
  // catches the drift that trade allows.
  const agents: Chip[] = [
    { label: 'Claude', href: '/automate/claude', logo: '/claude-logo.png', tone: 'gray' },
    { label: 'ChatGPT', href: '/automate/chatgpt', logo: '/mcp-clients/chatgpt-logo.png', tone: 'gray' },
    { label: 'Claude Code', href: '/automate/claude-code', logo: '/claude-code-bot-icon.png', tone: 'gray' },
    { label: 'Codex', href: '/automate/codex', logo: '/mcp-clients/codex-logo.png', tone: 'gray' },
    { label: 'Cursor', href: '/automate/cursor', logo: '/cursor-logo.png', tone: 'gray' },
    { label: 'VS Code', href: '/automate/vscode', logo: '/vscode-logo.png', tone: 'gray' },
    { label: 'Gemini CLI', href: '/automate/gemini-cli', logo: '/mcp-clients/gemini-logo.png', tone: 'gray' },
    { label: 'OpenClaw', href: '/automate/openclaw', logo: '/openclaw-logo.png', tone: 'gray' },
    { label: 'Hermes Agent', href: '/automate/hermes', logo: '/mcp-clients/hermes-logo.png', tone: 'gray' },
    { label: 'Grok', href: '/automate/grok', logo: '/mcp-clients/grok-logo.png', tone: 'gray' },
  ]

  const platforms: Chip[] = [
    { label: 'LinkedIn', href: '/socials/linkedin', logo: '/linkedin-logo.svg', tone: 'gray' },
    { label: 'X', href: '/socials/x', logo: '/x-logo.svg', tone: 'ink-strong' },
    { label: 'Instagram', href: '/socials/instagram', logo: '/instagram-logo.svg', tone: 'gray' },
    // `threads-white-icon.webp`, not `threads-logo.webp`: the latter is a white
    // glyph knocked out of a solid black circle, which flattens to a blob.
    { label: 'Threads', href: '/socials/threads', logo: '/threads-white-icon.webp', tone: 'ink-strong' },
    { label: 'Facebook', href: '/socials/facebook', logo: '/facebook-logo.svg', tone: 'gray' },
    { label: 'TikTok', href: '/socials/tiktok', logo: '/tiktok-logo.svg', tone: 'ink-strong' },
    { label: 'YouTube', href: '/socials/youtube', logo: '/youtube-logo.svg', tone: 'gray' },
    { label: 'Pinterest', href: '/socials/pinterest', logo: '/pinterest-logo.svg', tone: 'gray' },
  ]

  if (variant === 'grid') {
    return (
      <GridFooter
        cta={cta}
        navCols={navCols}
        copyright={t('copyright')}
        builtBy={t('builtBy')}
        signIn={{ href: isAuthed ? '/home' : loginHref, label: isAuthed ? tHeader('goToApp') : t('signIn') }}
        fallback={{ eyebrow: t('ctaEyebrow'), title: t('ctaTitle'), body: t('ctaBody') }}
      />
    )
  }

  return (
    <footer className="bg-band border-t border-[#D8D3C9]">
      <div className="px-4 md:px-10">
        <div className="mx-auto w-full max-w-[1280px] pt-12 md:pt-20 pb-8 md:pb-10 flex flex-col gap-8 md:gap-10">
          {/* The closing CTA, straight on the footer's own ground: no card, so
              nothing marks where the ask ends and the footer begins. */}
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 md:gap-12">
            <div className="flex flex-col gap-3 max-w-[760px]">
              <span className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]">
                {t('ctaEyebrow')}
              </span>
              <h2 className="font-ibm-plex font-bold text-ink text-[30px] md:text-[44px] leading-[1.1] tracking-[-0.015em]">
                {cta?.title ?? t('ctaTitle')}
              </h2>
              <p className="font-sans text-[15px] md:text-[16px] leading-[1.55] text-ink-soft">
                {cta?.description ?? t('ctaBody')}
              </p>
            </div>
            <div className="flex flex-col gap-2.5 md:items-end shrink-0">
              {cta?.action ?? (
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <Link
                    href={isAuthed ? '/home' : loginHref}
                    className={raisedButtonClass('primary', 'lg', 'justify-center')}
                  >
                    {isAuthed ? tHeader('goToApp') : t('startFree')}
                    <ArrowRight aria-hidden="true" className="w-4 h-4" strokeWidth={2.5} />
                  </Link>
                  <Link href="/automate" className={raisedButtonClass('neutral', 'lg', 'justify-center')}>
                    {t('connectAi')}
                  </Link>
                </div>
              )}
              <span className="font-sans text-[12.5px] text-[#8C857D] text-center md:text-right">{t('ctaFine')}</span>
            </div>
          </div>

          {/* Anty walks the rule between the ask and the rest of the footer,
              carrying a post. Click it, tap it or tab to it: it is a game. */}
          <AntyRunner />

          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 md:gap-10">
            {/* Brand */}
            <div className="flex flex-col gap-3.5 md:max-w-[460px]">
              <Link href="/" className="flex items-center gap-2.5 w-fit">
                <Image src="/logo.svg" alt="" width={26} height={26} className="w-[26px] h-[26px]" />
                <span className="font-ibm-plex text-[22px] font-bold text-ink tracking-[-0.5px]">
                  Antwork
                </span>
              </Link>
              <p className="font-sans text-[14px] leading-[22px] text-ink-soft">{t('description')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <span className="w-fit flex items-center gap-[7px] px-[11px] py-[7px] rounded-[3px] border border-[#D8D3C9] bg-paper">
                  <span className="w-1.5 h-1.5 rounded-full bg-flame shrink-0" />
                  <span className="font-mono text-[10px] font-semibold tracking-[0.9px] uppercase text-ink-muted">
                    {t('mcpBadge')}
                  </span>
                </span>
                <a
                  href="https://tools.launchllama.co/products/ai-social-media-manager-for-chatgpt-and-claude?utm_source=badge&utm_medium=referral"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-fit"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="https://tools.launchllama.co/featured-badge.png?v=2"
                    alt="Featured on Launch Llama Tools"
                    width={154}
                    height={40}
                    loading="lazy"
                  />
                </a>
              </div>
            </div>

          </div>

          <div className="w-full h-px bg-rule" />

          <nav className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-[1fr_1fr_1.45fr_1fr_1.1fr_0.8fr] gap-x-4 md:gap-x-8 gap-y-8">
            {navCols.map((col) => (
              <div
                key={col.title}
                className={cn('min-w-0 flex flex-col gap-3 items-start', col.wide && 'col-span-2 md:col-span-1')}
              >
                <span className={SECTION_HEAD}>{col.title}</span>
                {col.links.map((link) => (
                  <NavLink key={link.href} link={link} />
                ))}
              </div>
            ))}
          </nav>

          <div className="w-full h-px bg-rule" />

          <div className="flex flex-col gap-5">
            {[
              { head: t('worksWithAi'), more: { label: t('links.allApps'), href: '/automate' }, chips: agents },
              { head: t('postsTo'), more: { label: t('links.allPlatforms'), href: '/socials' }, chips: platforms },
            ].map((row) => (
              <div key={row.head} className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <span className={SECTION_HEAD}>{row.head}</span>
                  <Link
                    href={row.more.href as never}
                    className="inline-flex items-center gap-1 font-sans text-[12.5px] font-semibold text-flame hover:text-ink transition-colors"
                  >
                    {row.more.label}
                    <ArrowRight aria-hidden="true" className="w-3 h-3" strokeWidth={2.5} />
                  </Link>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                  {row.chips.map((chip) => (
                    <WorksWithChip key={chip.href} chip={chip} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-paper border-t border-[#D8D3C9] px-4 md:px-10">
        {/* One flat row of three items, not a left group and a right one.
            Grouping the copyright with the chip meant the two shared a
            non-wrapping row on a phone: the sentence was squeezed onto two
            cramped lines beside the chip while "Sign in" was pushed onto a line
            of its own, left-aligned under nothing.

            Flat, the copyright takes `w-full` below `sm` and so gets its own
            line and wraps at the real width; the chip and the button then share
            the next line, the button pushed right by `ml-auto`. Above `sm` the
            copyright returns to `w-auto`, all three sit on one line, and the
            same `ml-auto` does the job `justify-between` used to. */}
        <div className="mx-auto w-full max-w-[1280px] py-[18px] flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="w-full sm:w-auto font-sans text-[12.5px] text-ink-muted">{t('copyright')}</span>
          <span className="hidden sm:block w-px h-3.5 bg-[#D8D3C9]" />
          {/* A bordered chip rather than a bare photo-and-label pair. The
              outline is what lets the founder's actual photo sit here: an
              18px unframed headshot on the paper bar was busy enough that it
              had to be replaced by a three-tone stencil to keep quiet. Given a
              well of its own, the photo reads as a portrait instead of noise,
              and the stencil is no longer needed.

              Points at /about rather than ikergonzalez.dev: this was the one
              piece of founder presence on the site and it sent the reader off
              the domain, which loses both the visit and the internal link that
              tells a crawler the Person and the Organization are the same
              entity. /about carries the outbound link instead. */}
          <Link
            href={'/about' as never}
            className="group flex items-center gap-[9px] py-[7px] pl-[7px] pr-3 rounded-[10px] border border-rule bg-white hover:border-ink transition-colors"
          >
            {/* `object-top`, not the default centre: the source is a 2344x2776
                portrait, and centring it crops the face off the top. Same
                framing the blog byline uses. */}
            <Image
              src="/profile-croped.jpg"
              alt=""
              width={24}
              height={24}
              className="w-6 h-6 shrink-0 rounded-full object-cover object-top"
            />
            <span className="font-sans text-[14px] font-medium text-ink whitespace-nowrap group-hover:text-flame transition-colors">
              {t('builtBy')}
            </span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0 text-ink-faint group-hover:text-flame transition-colors" />
          </Link>

        {/* The canvas also carries an "All systems normal" line here. Nothing in
            the app knows whether that is true — there is no status endpoint or
            health surface for the page to read — so it would be a hardcoded
            claim that stays reassuring through an outage. Left out until
            something can answer the question. */}
        <div className="ml-auto flex items-center gap-2.5">
          <LanguageSwitcher />
          <Link href={isAuthed ? '/home' : loginHref} className={raisedButtonClass('neutral', 'sm')}>
            {isAuthed ? tHeader('goToApp') : t('signIn')}
            <ArrowRight className="w-[13px] h-[13px]" />
          </Link>
        </div>
        </div>
      </div>
    </footer>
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
      const ys: number[] = []
      for (let y = top; y > 0; y -= ROW_H) ys.unshift(y)
      for (let y = headBorder; y < b.height; y += ROW_H) ys.push(y)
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
  navCols,
  copyright,
  builtBy,
  signIn,
  fallback,
}: {
  cta?: { title: string; description?: string; action?: React.ReactNode; visual?: React.ReactNode }
  navCols: { title: string; links: FooterLink[] }[]
  copyright: string
  builtBy: string
  signIn: { href: string; label: string }
  fallback: { eyebrow: string; title: string; body: string }
}) {
  const longest = Math.max(...navCols.map((c) => c.links.length))
  const table = useRef<HTMLElement>(null)
  return (
    // Clipped sideways: where the table meets the viewport edge (md, no side
    // padding) its cells' hover corner marks would add a sliver of scroll.
    <footer className="relative overflow-x-clip bg-[#292824] text-[#EDEAE4]">
      <FooterGrid table={table} />
      <div className="relative">
        <div className="relative mx-auto grid w-full max-w-[1200px] items-center gap-10 px-4 py-16 md:grid-cols-2 md:px-0 md:py-20">
          <div className="flex flex-col gap-4">
            <h2 className="font-ibm-plex text-[32px] font-light leading-[1.12] tracking-[-0.02em] text-white md:text-[42px]">
              {cta?.title ?? fallback.title}
            </h2>
            <p className="max-w-[420px] text-[14.5px] leading-[1.55] text-[#B8B2AA]">{cta?.description ?? fallback.body}</p>
            <div className="pt-3">{cta?.action}</div>
          </div>
          {cta?.visual}
        </div>
      </div>

      <div className="relative mx-auto w-full max-w-[1200px] px-4 md:px-0">
        {/* Every link in a cell of its own, the columns padded with empty
            cells to the longest one, so the footer reads as one table. */}
        <nav ref={table} className="grid grid-cols-2 bg-[#292824] border-l border-t border-white/10 md:grid-cols-3 lg:grid-cols-[1fr_1fr_1.55fr_1.15fr_1.3fr_0.75fr]">
          {navCols.map((col) => (
            <div key={col.title} className="flex min-w-0 flex-col border-r border-white/10">
              <span className="flex h-[52px] items-center border-b border-white/10 bg-white/[0.05] px-4 font-mono text-[10.5px] font-semibold uppercase tracking-[1.6px] text-[#A8A29A]">
                {col.title}
              </span>
              {col.links.map((link) => (
                <GridLink key={link.href} link={link} />
              ))}
              {Array.from({ length: longest - col.links.length }, (_, i) => (
                <span key={i} className="hidden h-[44px] border-b border-white/10 lg:block" aria-hidden />
              ))}
            </div>
          ))}
        </nav>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 py-[18px]">
          <span className="w-full text-[12px] text-[#8C857D] sm:w-auto">{copyright}</span>
          <Link
            href={'/about' as never}
            className="group flex items-center gap-2 text-[12.5px] text-[#B8B2AA] transition-colors hover:text-white"
          >
            <Image src="/profile-croped.jpg" alt="" width={20} height={20} className="h-5 w-5 rounded-full object-cover object-top" />
            {builtBy}
          </Link>
          <div className="ml-auto flex items-center gap-3">
            <LanguageSwitcher />
            <Link
              href={signIn.href as never}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/20 px-3 py-1.5 text-[12.5px] font-semibold text-white transition-colors hover:border-white"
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
  const cls = cn(
    CELL_HOVER,
    'flex h-[44px] items-center gap-2 border-b border-white/10 px-4 text-[13.5px]',
    link.more ? 'font-semibold text-flame' : 'text-[#EDEAE4]'
  )
  const inner = (
    <>
      <span className="min-w-0 flex-1 truncate">{link.label}</span>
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
