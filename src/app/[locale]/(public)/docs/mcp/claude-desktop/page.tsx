'use client'

import { Link } from '@/i18n/routing'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function ClaudeDesktopPage() {
  const t = useTranslations('docs.mcp.claudeDesktop')
  const tNav = useTranslations('docs.nav')

  const toc = [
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
        <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          {t('subtitle')}
        </p>
      </div>

      <div className="space-y-3" id="configuration">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// configuration'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('configuration.content')}
        </p>
        <ul className="space-y-1 font-ibm-plex text-[13px] text-[#6B7280]">
          <li><span className="text-[#9CA3AF]">{t('configuration.macos')}</span> ~/Library/Application Support/Claude/claude_desktop_config.json</li>
          <li><span className="text-[#9CA3AF]">{t('configuration.windows')}</span> %APPDATA%\Claude\claude_desktop_config.json</li>
        </ul>
        <CodeBlock title="claude_desktop_config.json" code={`{
  "mcpServers": {
    "antwork": {
      "url": "https://api.antwork.io/mcp",
      "headers": {
        "X-API-Key": "ak_your_key_here"
      }
    }
  }
}`} />
      </div>

      <div className="space-y-3" id="usage">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// usage'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('usage.content')}
        </p>
        <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-2 font-ibm-plex text-[13px] text-[#6B7280]">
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
