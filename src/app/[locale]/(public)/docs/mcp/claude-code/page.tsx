'use client'

import { Link } from '@/i18n/routing'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

export default function ClaudeCodePage() {
  const t = useTranslations('docs.mcp.claudeCode')
  const tNav = useTranslations('docs.nav')

  const toc = [
    { id: 'prerequisites', label: t('toc.prerequisites') },
    { id: 'installation', label: t('toc.installation') },
    { id: 'verify', label: t('toc.verify') },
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

      {/* Prerequisites */}
      <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-3" id="prerequisites">
        <h3 className="font-jetbrains text-sm font-semibold text-[#FAFAFA] lowercase">{t('prerequisites.heading')}</h3>
        <ul className="space-y-1.5 font-ibm-plex text-[13px] text-[#6B7280]">
          <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-palette-orange flex-shrink-0" /> {t('prerequisites.item1')}</li>
          <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-palette-orange flex-shrink-0" /> {t('prerequisites.item2')}</li>
        </ul>
      </div>

      {/* Installation */}
      <div className="space-y-3" id="installation">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// installation'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          Run the following command to add Antwork as a remote MCP server. No API key or header is needed — authentication is handled automatically via OAuth.
        </p>
        <CodeBlock title="terminal" code={`claude mcp add antwork --transport http https://api.antwork.io/mcp`} />
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          On first use, your browser will open automatically for you to log in and approve permissions. Once approved, Claude Code stores your tokens and refreshes them in the background.
        </p>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          This is equivalent to the following entry in your settings file:
        </p>
        <CodeBlock title=".claude/settings.json" code={`{
  "mcpServers": {
    "antwork": {
      "type": "http",
      "url": "https://api.antwork.io/mcp"
    }
  }
}`} />
      </div>

      {/* Verify */}
      <div className="space-y-3" id="verify">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// verify'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          {t('verify.content')}
        </p>
        <CodeBlock title="claude code" code={`> list my connected social accounts`}>
          <pre className="font-jetbrains text-[13px] leading-relaxed">
            <span className="text-[#FAFAFA]">&gt; list my connected social accounts</span>{'\n'}
            <span className="text-[#6B7280]">{'  using '}</span><span className="text-palette-orange">antwork.list_social_accounts</span>{'\n\n'}
            <span className="text-[#6B7280]">{'  ['}</span><span className="text-palette-orange">done</span><span className="text-[#6B7280]">{'] found 3 accounts:'}</span>{'\n'}
            <span className="text-[#6B7280]">{'  '}</span><span className="text-[#FAFAFA]">1. linkedin (iker gonzalez)</span>{'\n'}
            <span className="text-[#6B7280]">{'  '}</span><span className="text-[#FAFAFA]">2. x (@antwork_io)</span>{'\n'}
            <span className="text-[#6B7280]">{'  '}</span><span className="text-[#FAFAFA]">3. instagram (@antwork.io)</span>
          </pre>
        </CodeBlock>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/authentication" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('previous')}</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">{t('navPrev')}</span>
        </Link>
        <Link href="/docs/mcp/claude-desktop" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
