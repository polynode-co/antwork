'use client'

import { Link } from '@/i18n/routing'
import Image from 'next/image'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function WindsurfPage() {
  const t = useTranslations('docs.mcp.windsurf')
  const tNav = useTranslations('docs.nav')

  const toc = [
    { id: 'prerequisites', label: t('toc.prerequisites') },
    { id: 'configuration', label: t('toc.configuration') },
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
          <Image src="/mcp-clients/windsurf-logo.png" alt="Windsurf" width={40} height={40} className="rounded" />
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
        </div>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          {t('subtitle')}
        </p>
      </div>

      <div className="space-y-3" id="prerequisites">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// prerequisites'}</span>
        <ul className="space-y-2 font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          <li className="flex items-start gap-2"><span className="text-palette-orange mt-0.5">•</span> <span>{t('prerequisites.item1')}</span></li>
          <li className="flex items-start gap-2"><span className="text-palette-orange mt-0.5">•</span> <span>{t('prerequisites.item2')}</span></li>
        </ul>
      </div>

      <div className="space-y-3" id="configuration">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// configuration'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          Add the following to your Windsurf MCP configuration. No API key or headers are needed — Windsurf will handle OAuth authentication automatically via a browser consent flow.
        </p>
        <CodeBlock title="windsurf mcp config" code={`{
  "mcpServers": {
    "antwork": {
      "serverUrl": "https://api.antwork.io/mcp"
    }
  }
}`} />
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          On first use, your browser will open for you to log in and approve permissions. Tokens are stored and refreshed automatically.
        </p>
      </div>

      <div className="space-y-3" id="usage">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// usage'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('usage.content')}
        </p>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/mcp/cursor" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
        </Link>
        <Link href="/docs/mcp/gemini-cli" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
