'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'

const mcpClients = [
  { name: 'Claude Code', logo: '/claude-code-bot-icon.png', href: '/docs/mcp/claude-code' },
  { name: 'Claude Desktop', logo: '/mcp-clients/claude-logo.svg', href: '/docs/mcp/claude-desktop' },
  { name: 'Cursor', logo: '/cursor-logo.png', href: '/docs/mcp/cursor' },
  { name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png', invert: true, href: '/docs/mcp/chatgpt' },
  { name: 'VS Code', logo: '/vscode-logo.png', href: '/docs/mcp/vscode' },
  { name: 'Windsurf', logo: '/mcp-clients/windsurf-logo.png', href: '/docs/mcp/windsurf' },
  { name: 'Gemini CLI', logo: '/mcp-clients/gemini-logo.png', href: '/docs/mcp/gemini-cli' },
  { name: 'OpenClaw', logo: '/openclaw-logo.png', href: '/docs/mcp/openclaw' },
]

const socialPlatforms = [
  { name: 'LinkedIn', logo: '/linkedin-logo.svg', href: '/socials/linkedin' },
  { name: 'X', logo: '/x-logo.svg', invert: true, href: '/socials/x' },
  { name: 'Instagram', logo: '/Instagram_logo_2022.svg.webp', unoptimized: true, href: '/socials/instagram' },
  { name: 'Facebook', logo: '/facebook-logo.svg', href: '/socials/facebook' },
  { name: 'YouTube', logo: '/youtube-logo.svg', href: '/socials/youtube' },
  { name: 'TikTok', logo: '/tiktok-logo.svg', invert: true, href: '/socials/tiktok' },
  { name: 'Threads', logo: '/threads-white-icon.webp', unoptimized: true, href: '/socials/threads' },
  { name: 'Pinterest', logo: '/pinterest-logo.svg', href: '/socials/pinterest' },
]

function LogoCard({ name, logo, invert, unoptimized, href }: { name: string; logo: string; invert?: boolean; unoptimized?: boolean; href?: string }) {
  const content = (
    <div className="flex flex-col items-center justify-center gap-2 w-[72px] h-[72px] md:w-[100px] md:h-[100px] rounded-[12px] md:rounded-[14px] bg-[#111111] border border-[#222222] hover:border-[#444] transition-colors group">
      <div className="w-8 h-8 md:w-11 md:h-11 flex items-center justify-center">
        <Image
          src={logo}
          alt={name}
          width={44}
          height={44}
          className={`object-contain w-full h-full opacity-70 group-hover:opacity-100 transition-opacity ${invert ? 'brightness-0 invert' : ''}`}
          unoptimized={unoptimized}
        />
      </div>
      <span className="font-jetbrains text-[8px] md:text-[9px] text-[#777] group-hover:text-[#999] transition-colors leading-none">
        {name}
      </span>
    </div>
  )

  if (href) {
    return <Link href={href}>{content}</Link>
  }
  return content
}

function DataFlowLine({ direction = 'right' }: { direction?: 'left' | 'right' }) {
  return (
    <div className="relative w-[72px] h-[2px] overflow-hidden">
      {/* Static track */}
      <div className="absolute inset-0 bg-[#222]" />
      {/* Animated dot */}
      <div
        className={`absolute top-0 h-full w-3 rounded-full ${
          direction === 'right' ? 'animate-data-flow-right' : 'animate-data-flow-left'
        }`}
        style={{
          background: 'linear-gradient(90deg, transparent, #E8813A, transparent)',
        }}
      />
      {/* Second dot, staggered */}
      <div
        className={`absolute top-0 h-full w-3 rounded-full ${
          direction === 'right' ? 'animate-data-flow-right-delayed' : 'animate-data-flow-left-delayed'
        }`}
        style={{
          background: 'linear-gradient(90deg, transparent, #E8813A, transparent)',
        }}
      />
    </div>
  )
}

function BridgeDiagram() {
  return (
    <div className="flex items-center justify-center w-full max-w-[1200px] mx-auto">
      {/* Left — MCP Clients */}
      <div className="flex-1 flex flex-col items-end gap-4">
        <div className="flex gap-4">
          {mcpClients.slice(0, 4).map((c) => (
            <LogoCard key={c.name} {...c} />
          ))}
        </div>
        <div className="flex gap-4">
          {mcpClients.slice(4, 8).map((c) => (
            <LogoCard key={c.name} {...c} />
          ))}
        </div>
      </div>

      {/* Center — Hub */}
      <div className="flex items-center gap-3 shrink-0 mx-4">
        <DataFlowLine direction="right" />
        <div className="flex flex-col items-center gap-1.5 bg-palette-orange rounded-xl px-8 py-6">
          <span className="font-jetbrains text-[26px] font-bold text-[#0A0A0A]">&gt;_</span>
          <span className="font-jetbrains text-[16px] font-bold text-[#0A0A0A]">antwork</span>
          <span className="font-jetbrains text-[10px] text-[#0A0A0A]/50">mcp server</span>
        </div>
        <DataFlowLine direction="right" />
      </div>

      {/* Right — Social Platforms */}
      <div className="flex-1 flex flex-col items-start gap-4">
        <div className="flex gap-4">
          {socialPlatforms.slice(0, 4).map((p) => (
            <LogoCard key={p.name} {...p} />
          ))}
        </div>
        <div className="flex gap-4">
          {socialPlatforms.slice(4, 8).map((p) => (
            <LogoCard key={p.name} {...p} />
          ))}
        </div>
      </div>
    </div>
  )
}

export default function TerminalHero() {
  const t = useTranslations('landing.terminal.hero')

  return (
    <section className="flex flex-col items-center justify-center px-6 md:px-[80px] pt-32 md:pt-40 pb-20 gap-12 min-h-screen">
      <div className="inline-flex items-center gap-2 px-4 py-1.5 border border-[#2a2a2a]">
        <div className="w-1.5 h-1.5 rounded-full bg-palette-orange" />
        <span className="font-jetbrains text-xs text-[#6B7280] lowercase">{t('badge')}</span>
      </div>

      <div className="flex flex-col items-center gap-6 max-w-[1100px]">
        <h1 className="font-jetbrains text-4xl sm:text-5xl md:text-[56px] font-bold text-[#FAFAFA] lowercase leading-[1.1] text-center">
          {t('title')}
        </h1>
        <p className="font-ibm-plex text-lg md:text-xl text-[#6B7280] text-center max-w-[700px] leading-relaxed whitespace-pre-line">
          {t('subtitle')}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">

        <Link
          href="/login"
          className="inline-flex items-center justify-center w-full sm:w-auto px-8 py-3.5 bg-palette-orange font-jetbrains text-sm font-medium text-[#0A0A0A] lowercase hover:bg-palette-orange/90 transition-colors"
        >
          {t('ctaPrimary')}
        </Link>
        <Link
          href="/docs"
          className="inline-flex items-center justify-center w-full sm:w-auto px-8 py-3.5 border border-[#2a2a2a] font-jetbrains text-sm text-[#FAFAFA] lowercase hover:border-[#3a3a3a] transition-colors"
        >
          {t('ctaSecondary')}
        </Link>
      </div>

      {/* Bridge Diagram — Desktop */}
      <div className="hidden lg:block w-full">
        <BridgeDiagram />
      </div>

      {/* Bridge Diagram — Mobile & Tablet */}
      <div className="flex lg:hidden flex-col items-center gap-0 w-full">
        <div className="flex flex-col gap-2 w-full">
          <div className="flex gap-2 justify-center">
            {mcpClients.slice(0, 4).map((c) => (
              <LogoCard key={c.name} {...c} />
            ))}
          </div>
          <div className="flex gap-2 justify-center">
            {mcpClients.slice(4, 8).map((c) => (
              <LogoCard key={c.name} {...c} />
            ))}
          </div>
        </div>

        <div className="relative w-[2px] h-8 my-1 overflow-hidden">
          <div className="absolute inset-0 bg-[#222]" />
          <div className="absolute left-0 w-full h-3 rounded-full animate-data-flow-down" style={{ background: 'linear-gradient(180deg, transparent, #E8813A, transparent)' }} />
        </div>

        <div className="flex flex-col items-center gap-1 bg-palette-orange rounded-xl px-8 py-5">
          <span className="font-jetbrains text-[22px] font-bold text-[#0A0A0A]">&gt;_</span>
          <span className="font-jetbrains text-[14px] font-bold text-[#0A0A0A]">antwork</span>
          <span className="font-jetbrains text-[9px] text-[#0A0A0A]/50">mcp server</span>
        </div>

        <div className="relative w-[2px] h-8 my-1 overflow-hidden">
          <div className="absolute inset-0 bg-[#222]" />
          <div className="absolute left-0 w-full h-3 rounded-full animate-data-flow-down" style={{ background: 'linear-gradient(180deg, transparent, #E8813A, transparent)' }} />
        </div>

        <div className="flex flex-col gap-2 w-full">
          <div className="flex gap-2 justify-center">
            {socialPlatforms.slice(0, 4).map((p) => (
              <LogoCard key={p.name} {...p} />
            ))}
          </div>
          <div className="flex gap-2 justify-center">
            {socialPlatforms.slice(4, 8).map((p) => (
              <LogoCard key={p.name} {...p} />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
