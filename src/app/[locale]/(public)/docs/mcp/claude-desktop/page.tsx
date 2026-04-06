'use client'

import { Link } from '@/i18n/routing'
import Image from 'next/image'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function ClaudeDesktopPage() {
  const t = useTranslations('docs.mcp.claudeDesktop')
  const tNav = useTranslations('docs.nav')

  const toc = [
    { id: 'prerequisites', label: t('toc.prerequisites') },
    { id: 'step-1', label: t('toc.step1') },
    { id: 'step-2', label: t('toc.step2') },
    { id: 'step-3', label: t('toc.step3') },
    { id: 'step-4', label: t('toc.step4') },
    { id: 'usage', label: t('toc.usage') },
  ]

  return (
    <DocsPage toc={toc}>
    <div className="space-y-10">
      <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
        <span className="text-[#4B5563]">{t('breadcrumb')}</span>
        <span className="text-[#4B5563]">/</span>
        <span className="text-[#9CA3AF]">{t('title')}</span>
      </div>

      <div className="space-y-4">
        <div className="flex items-center gap-4">
          <Image src="/mcp-clients/claude-logo.svg" alt="Claude Desktop" width={40} height={40} className="rounded" />
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
        </div>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          {t('subtitle')}
        </p>
      </div>

      <div className="space-y-3" id="prerequisites">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// prerequisites'}</span>
        <ul className="space-y-2 font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          <li className="flex items-start gap-2"><span className="text-palette-orange mt-0.5">•</span> <span>{t('prerequisites.item1')}</span></li>
          <li className="flex items-start gap-2"><span className="text-palette-orange mt-0.5">•</span> <span>{t('prerequisites.item2')}</span></li>
        </ul>
      </div>

      <div className="space-y-1.5" id="step-1">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// step 1 — open connectors'}</span>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('config.step1')}
        </p>
      </div>

      <div className="space-y-1.5" id="step-2">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// step 2 — add custom connector'}</span>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('config.step2')}
        </p>
      </div>

      <div className="space-y-3" id="step-3">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// step 3 — enter details'}</span>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('config.step3')}
        </p>
        <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-4 space-y-2">
          <div className="flex items-center gap-3">
            <span className="font-jetbrains text-[#4B5563] w-36 flex-shrink-0">Name</span>
            <span className="font-jetbrains text-[#FAFAFA]">antwork</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-jetbrains text-[#4B5563] w-36 flex-shrink-0">Remote MCP server URL</span>
            <span className="font-jetbrains text-[#FAFAFA]">https://api.antwork.io/mcp</span>
          </div>
        </div>
      </div>

      <div className="space-y-1.5" id="step-4">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// step 4 — authorize'}</span>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('config.step4')}
        </p>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('config.result')}
        </p>
      </div>

      <div className="space-y-3" id="usage">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// usage'}</span>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('usage.content')}
        </p>
        <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-2 font-ibm-plex text-[15px] text-[#6B7280]">
          <p className="text-[#9CA3AF]">{t('usage.examplePromptsLabel')}</p>
          <ul className="space-y-1.5">
            <li className="flex items-center gap-2"><span className="text-palette-orange">&gt;</span> <span className="text-[#FAFAFA]">{t('usage.example1')}</span></li>
            <li className="flex items-center gap-2"><span className="text-palette-orange">&gt;</span> <span className="text-[#FAFAFA]">{t('usage.example2')}</span></li>
            <li className="flex items-center gap-2"><span className="text-palette-orange">&gt;</span> <span className="text-[#FAFAFA]">{t('usage.example3')}</span></li>
          </ul>
        </div>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/mcp/claude-code" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
        </Link>
        <Link href="/docs/mcp/cursor" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
