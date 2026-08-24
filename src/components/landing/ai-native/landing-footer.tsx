'use client'

import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import {
  AudioLines,
  Blocks,
  Bot,
  BookOpen,
  Briefcase,
  Building2,
  CalendarClock,
  ChartNoAxesColumn,
  CircleDollarSign,
  Code,
  FileText,
  GitCompare,
  LayoutGrid,
  type LucideIcon,
  Mail,
  Newspaper,
  PanelsTopLeft,
  PenLine,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
  Wrench,
} from 'lucide-react'

type FooterLink = {
  label: string
  href: string
  external?: boolean
  /**
   * Every link carries a glyph. Most are lucide outlines; the platform column
   * uses the real brand marks out of `public/`, knocked back to a flat silhouette
   * so eight logos don't turn the footer into a sticker sheet. lucide dropped its
   * brand icons, so there is no outline equivalent to reach for.
   */
  icon?: LucideIcon
  logo?: string
  /**
   * How to mute the mark. Both keep the footer monochrome; they differ in what
   * they do to a mark that has more than one colour in it.
   *
   * `ink` (the default) is `brightness-0`: every opaque pixel becomes black.
   * Right for the platform marks, which are single-colour glyphs on
   * transparency, and for any white-on-transparent mark that would otherwise
   * vanish on cream.
   *
   * `gray` is `grayscale`: colours collapse to their luminance, so a light
   * glyph on a dark tile stays light on dark. Needed for the agent marks,
   * which carry their shape in colour rather than in the alpha — flattened to
   * ink, Claude and Cursor become solid squares and OpenClaw and Claude Code
   * become blobs.
   *
   * `ink-strong` is `ink` at a heavier resting weight. The default 35% suits a
   * solid glyph like Threads; a thin stroke like the Windsurf mark all but
   * disappears at it and needs the extra weight to read at 15px.
   */
  logoTone?: 'ink' | 'ink-strong' | 'gray'
}

function FooterLinkItem({ link }: { link: FooterLink }) {
  const Icon = link.icon
  const className =
    'group inline-flex items-center gap-2.5 font-sans text-[13px] text-[#555555] hover:text-[#1A1A1A] transition-colors'

  const body = (
    <>
      {Icon ? (
        <Icon
          aria-hidden="true"
          strokeWidth={1.75}
          className="w-[15px] h-[15px] shrink-0 text-[#A8A29B] group-hover:text-[#1A1A1A] transition-colors"
        />
      ) : link.logo ? (
        <Image
          src={link.logo}
          alt=""
          aria-hidden="true"
          width={15}
          height={15}
          // `unoptimized` because `dangerouslyAllowSVG` is off in next.config —
          // the same reason `posts-to-grid.tsx` renders these marks this way.
          unoptimized
          className={`w-[15px] h-[15px] shrink-0 object-contain transition-opacity ${
            link.logoTone === 'gray'
              ? 'grayscale opacity-75 group-hover:opacity-100'
              : link.logoTone === 'ink-strong'
                ? 'brightness-0 opacity-65 group-hover:opacity-100'
                : 'brightness-0 opacity-35 group-hover:opacity-70'
          }`}
        />
      ) : null}
      <span>{link.label}</span>
    </>
  )

  if (link.external) {
    return (
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {body}
      </a>
    )
  }
  return (
    <Link href={link.href as never} className={className}>
      {body}
    </Link>
  )
}

export function LandingFooter() {
  const t = useTranslations('aiNative.footer')

  const cols: { title: string; links: FooterLink[] }[] = [
    {
      title: t('sections.product'),
      links: [
        { label: t('links.howItWorks'), href: '/#how-it-works', icon: Workflow },
        { label: t('links.pricing'), href: '/pricing', icon: CircleDollarSign },
        // The only site-wide link into /docs/mcp. Before this the docs cluster
        // had no inbound link at all from the marketing site: the one href in
        // install-panel.tsx lives inside StalledStatus, which renders only
        // after an install attempt stalls, and the /connect FAQ mentioned the
        // path as prose rather than a link.
        { label: t('links.docs'), href: '/docs/mcp', icon: BookOpen },
        // Likewise the only site-wide link into /docs/cli. The CLI page shipped
        // reachable from llms.txt and the sitemap but from no human-facing link
        // at all, which is the same hole this column was created to close.
        { label: t('links.cli'), href: '/docs/cli', icon: Terminal },
        { label: t('links.skills'), href: '/skills', icon: Blocks },
        // The only site-wide link into /automate, for the same reason the
        // /docs/mcp entry above exists. It points at the index rather than a
        // hub or a leaf, so this row never needs editing as clients and pairs
        // land behind it.
        { label: t('links.automate'), href: '/automate', icon: Bot },
        { label: t('links.freeTools'), href: '/tools', icon: Wrench },
      ],
    },
    {
      title: t('sections.features'),
      links: [
        { label: t('links.features.mcpApps'), href: '/features/mcp-apps', icon: PanelsTopLeft },
        { label: t('links.features.voiceProfiles'), href: '/features/voice-profiles', icon: AudioLines },
        { label: t('links.features.aiContent'), href: '/features/ai-content', icon: Sparkles },
        { label: t('links.features.scheduling'), href: '/features/scheduling', icon: CalendarClock },
        { label: t('links.features.analytics'), href: '/features/analytics', icon: ChartNoAxesColumn },
        { label: t('links.features.workspaces'), href: '/features/workspaces', icon: LayoutGrid },
      ],
    },
    {
      title: t('sections.solutions'),
      links: [
        { label: t('links.solutions.agencies'), href: '/solutions/agencies', icon: Building2 },
        { label: t('links.solutions.businesses'), href: '/solutions/businesses', icon: Briefcase },
        { label: t('links.solutions.contentCreators'), href: '/solutions/content-creators', icon: PenLine },
      ],
    },
    {
      title: t('sections.platforms'),
      links: [
        { label: 'LinkedIn', href: '/socials/linkedin', logo: '/linkedin-logo.svg' },
        { label: 'X', href: '/socials/x', logo: '/x-logo.svg' },
        { label: 'Instagram', href: '/socials/instagram', logo: '/instagram-logo.svg' },
        { label: 'TikTok', href: '/socials/tiktok', logo: '/tiktok-logo.svg' },
        { label: 'Facebook', href: '/socials/facebook', logo: '/facebook-logo.svg' },
        // `threads-white-icon.webp`, not `threads-logo.webp`: the latter is a
        // white glyph knocked out of a solid black circle, so `brightness-0`
        // flattens it into a filled blob. This one is the bare glyph on alpha.
        { label: 'Threads', href: '/socials/threads', logo: '/threads-white-icon.webp' },
        { label: 'YouTube', href: '/socials/youtube', logo: '/youtube-logo.svg' },
        { label: 'Pinterest', href: '/socials/pinterest', logo: '/pinterest-logo.svg' },
      ],
    },
    {
      // One row per agent, mirroring the platforms column above it. The two
      // together are the footer's whole statement: these AIs, those networks.
      // Hardcoded rather than derived from MCP_CLIENTS so the footer does not
      // pull the automate data into every page's bundle for eight links —
      // `automation-linking.test.ts` asserts this list matches the routes.
      title: t('sections.agents'),
      links: [
        // Grayscale rather than ink, so the contrast inside each mark survives
        // and the shape stays readable at 15px.
        { label: 'Claude', href: '/automate/claude-desktop', logo: '/mcp-clients/claude-logo.svg', logoTone: 'gray' },
        { label: 'ChatGPT', href: '/automate/chatgpt', logo: '/mcp-clients/chatgpt-logo.png', logoTone: 'gray' },
        { label: 'Claude Code', href: '/automate/claude-code', logo: '/claude-code-bot-icon.png', logoTone: 'gray' },
        { label: 'OpenClaw', href: '/automate/openclaw', logo: '/openclaw-logo.png', logoTone: 'gray' },
        { label: 'Cursor', href: '/automate/cursor', logo: '/cursor-logo.png', logoTone: 'gray' },
        { label: 'VS Code', href: '/automate/vscode', logo: '/vscode-logo.png', logoTone: 'gray' },
        // The exception: this mark is white on transparency, so grayscale
        // leaves it white and it disappears on the cream footer. Ink is what
        // makes it visible at all, and it is a thin enough stroke to need the
        // heavier weight to hold its own next to the seven grey marks.
        {
          label: 'Windsurf',
          href: '/automate/windsurf',
          logo: '/mcp-clients/windsurf-logo.png',
          logoTone: 'ink-strong',
        },
        { label: 'Gemini CLI', href: '/automate/gemini-cli', logo: '/mcp-clients/gemini-logo.png', logoTone: 'gray' },
      ],
    },
    {
      title: t('sections.company'),
      links: [
        { label: t('links.blog'), href: '/blog', icon: Newspaper },
        { label: t('links.compare'), href: '/compare', icon: GitCompare },
        // Plain `Code`, not a GitHub mark: lucide dropped its brand icons (see
        // the note on FooterLink.icon) and there is no github logo in public/.
        {
          label: t('links.github'),
          href: 'https://github.com/iker-gonzalez/antwork-skills',
          external: true,
          icon: Code,
        },
        { label: t('links.contact'), href: '/contact', icon: Mail },
        { label: t('links.privacy'), href: '/privacy', icon: ShieldCheck },
        { label: t('links.terms'), href: '/terms', icon: FileText },
      ],
    },
  ]

  return (
    // A warm light grey, one step down from the page's #FDFCF9 cream, so the
    // footer reads as a separate band without a hard rule across the page.
    <footer className="bg-[#F4F2ED] border-t border-[#EAE7E0] px-6 md:px-12 lg:px-[72px] pt-20 md:pt-24 pb-10 flex flex-col gap-12">
      <div className="relative flex flex-col xl:flex-row gap-12 xl:gap-16">
        {/* Brand */}
        <div className="flex flex-col gap-5 max-w-[340px]">
          <Link href="/" className="flex items-center gap-3 group">
            {/* Bare mark, matching the header. See the note there. */}
            <Image
              src="/logo.svg"
              alt="Antwork"
              width={56}
              height={56}
              className="w-14 h-14 shrink-0"
            />
            <span className="text-[30px] font-bold text-[#1A1A1A] tracking-[-0.02em]">
              Antwork
            </span>
          </Link>
          <p className="font-sans text-[#555555] text-[14.5px] leading-[1.75]">
            {t('description')}
          </p>
        </div>

        {/* Link columns */}
        <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-6 gap-x-8 gap-y-10 md:gap-x-10 xl:gap-x-10">
          {cols.map((col) => (
            <div key={col.title} className="flex flex-col gap-3.5">
              <span className="font-sans text-[12px] font-bold tracking-[0.12em] text-[#1A1A1A] mb-1">
                {col.title.toUpperCase()}
              </span>
              {col.links.map((link) => (
                <FooterLinkItem key={link.label} link={link} />
              ))}
            </div>
          ))}
        </div>

        {/* Reward for scrolling this far. Decorative only: aria-hidden and
            pointer-events-none so it never intercepts a link, and wide screens
            only, where the columns actually leave room for it. */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute right-0 bottom-0 hidden xl:flex flex-col items-center gap-2"
        >
          <Image
            src="/logo.svg"
            alt=""
            width={96}
            height={96}
            className="w-24 h-24 opacity-[0.07]"
          />
          <span className="font-sans text-[11px] leading-tight text-center text-[#1A1A1A] opacity-25 max-w-[140px]">
            {t('watermark')}
          </span>
        </div>
      </div>

      {/* One bottom rule: attribution left, copyright centred, sign-in right.
          The sign-in stays deliberately quiet so it doesn't compete with the
          install-first CTA further up, but returning users who scroll here can
          still find it. */}
      <div className="pt-6 border-t border-[#E5E2DC] flex flex-col sm:flex-row items-center justify-between gap-4">
        <a
          href="https://www.linkedin.com/in/ikgonzal/"
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex items-center gap-2 font-sans text-[12px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
        >
          {/* A three-tone stencil of the founder's photo rather than the photo
              itself, so the mark sits with the illustrated feel of the rest of
              the footer. Source lives in the repo; regenerate from a new photo
              rather than editing this file. */}
          <Image
            src="/iker-illustrated.webp"
            alt="Iker G."
            width={24}
            height={24}
            className="rounded-full object-cover w-6 h-6 border border-[#E5E2DC]"
          />
          <span>
            Built by{' '}
            <span className="font-semibold text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
              Iker
            </span>
          </span>
        </a>
        <p className="order-last sm:order-none font-sans text-[13px] text-[#777777] text-center">
          {t('copyright')}
        </p>

        <Link
          href="/login"
          className="font-sans text-[11.5px] text-[#999999] hover:text-[#1A1A1A] transition-colors"
        >
          Already using Antwork? Sign in →
        </Link>
      </div>
    </footer>
  )
}
