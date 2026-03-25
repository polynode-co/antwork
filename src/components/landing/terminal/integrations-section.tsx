'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'

const mcpClientMeta = [
  { name: 'claude code', logo: '/claude-code-bot-icon.png', key: 'claudeCode' },
  { name: 'claude desktop', logo: '/mcp-clients/claude-logo.svg', key: 'claudeDesktop' },
  { name: 'cursor', logo: '/cursor-logo.png', key: 'cursor' },
  { name: 'windsurf', logo: '/mcp-clients/windsurf-logo.png', key: 'windsurf' },
  { name: 'gemini cli', logo: '/mcp-clients/gemini-logo.png', key: 'geminiCli' },
  { name: 'chatgpt', logo: '/mcp-clients/chatgpt-logo.png', invert: true, key: 'chatGpt' },
  { name: 'openclaw', logo: '/openclaw-logo.png', key: 'openclaw' },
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
          <div key={client.name} className="flex flex-col items-center gap-5 p-8 border border-[#2a2a2a] bg-[#0F0F0F] text-center">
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
          </div>
        ))}
      </div>

      <div className="w-full max-w-[1200px] border border-[#2a2a2a] bg-[#0F0F0F] p-8 flex flex-col md:flex-row items-center gap-6 md:gap-12">
        <span className="font-jetbrains text-[40px] font-bold text-palette-orange">{'{}'}</span>
        <div className="flex flex-col gap-2 text-center md:text-left">
          <h3 className="font-jetbrains text-lg font-bold text-[#FAFAFA] lowercase">{t('restApiTitle')}</h3>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed lowercase">{t('restApiDesc')}</p>
        </div>
      </div>
    </section>
  )
}
