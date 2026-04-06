'use client'

import React from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'

const mcpClientMeta = [
  { name: 'claude code', logo: '/claude-code-bot-icon.png', key: 'claudeCode', href: '/docs/mcp/claude-code' },
  { name: 'claude desktop', logo: '/mcp-clients/claude-logo.svg', key: 'claudeDesktop', href: '/docs/mcp/claude-desktop' },
  { name: 'cursor', logo: '/cursor-logo.png', key: 'cursor', href: '/docs/mcp/cursor' },
  { name: 'windsurf', logo: '/mcp-clients/windsurf-logo.png', key: 'windsurf', href: '/docs/mcp/windsurf' },
  { name: 'gemini cli', logo: '/mcp-clients/gemini-logo.png', key: 'geminiCli', href: '/docs/mcp/gemini-cli' },
  { name: 'chatgpt', logo: '/mcp-clients/chatgpt-logo.png', invert: true, key: 'chatGpt', href: '/docs/mcp/chatgpt' },
  { name: 'openclaw', logo: '/openclaw-logo.png', key: 'openclaw', href: '/docs/mcp/openclaw' },
  { name: 'vs code', logo: '/vscode-logo.png', key: 'vscode', href: '/docs/mcp/vscode' },
  { name: 'jetbrains', logo: '/jetbrains-logo.png', key: 'jetbrains', href: '/docs/mcp/jetbrains' },
]

export default function IntegrationsSection() {
  const t = useTranslations('landing.terminal.integrations')

  return (
    <section className="flex flex-col items-center px-6 md:px-[120px] py-20 gap-12 border-t border-[#1a1a1a]">
      <span className="font-jetbrains text-xs text-palette-orange tracking-wider lowercase">{t('label')}</span>
      <h2 className="font-jetbrains text-2xl md:text-4xl font-bold text-[#FAFAFA] lowercase text-center">{t('title')}</h2>
      <p className="font-ibm-plex text-base text-[#6B7280] text-center max-w-[700px] leading-relaxed lowercase">{t('subtitle')}</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 w-full max-w-[1200px]">
        {mcpClientMeta.map((client) => (
          <Link key={client.name} href={client.href} className="flex flex-col items-center gap-5 p-8 border border-[#2a2a2a] bg-[#0F0F0F] text-center hover:border-[#444] hover:bg-[#111] transition-colors">
            <div className="w-16 h-16 flex items-center justify-center">
              <Image
                src={client.logo}
                alt={client.name}
                width={64}
                height={64}
                className={`object-contain ${client.invert ? 'brightness-0 invert opacity-70' : ''}`}
              />
            </div>
            <h3 className="font-jetbrains text-base font-bold text-[#FAFAFA] lowercase">{client.name}</h3>
            <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">{t(client.key)}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}
