'use client'

import { Link } from '@/i18n/routing'
import Image from 'next/image'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

const mcpClients = [
  { href: '/docs/mcp/chatgpt', logo: '/mcp-clients/chatgpt-logo.png', invert: true, labelKey: 'chatGptLabel', summaryKey: 'chatGptSummary' },
  { href: '/docs/mcp/claude-code', logo: '/claude-code-bot-icon.png', labelKey: 'claudeCodeLabel', summaryKey: 'claudeCodeSummary' },
  { href: '/docs/mcp/claude-desktop', logo: '/mcp-clients/claude-logo.svg', labelKey: 'claudeDesktopLabel', summaryKey: 'claudeDesktopSummary' },
  { href: '/docs/mcp/cursor', logo: '/cursor-logo.png', labelKey: 'cursorLabel', summaryKey: 'cursorSummary' },
  { href: '/docs/mcp/gemini-cli', logo: '/mcp-clients/gemini-logo.png', labelKey: 'geminiCliLabel', summaryKey: 'geminiCliSummary' },
  { href: '/docs/mcp/jetbrains', logo: '/jetbrains-logo.png', labelKey: 'jetbrainsLabel', summaryKey: 'jetbrainsSummary' },
  { href: '/docs/mcp/openclaw', logo: '/openclaw-logo.png', labelKey: 'openclawLabel', summaryKey: 'openclawSummary' },
  { href: '/docs/mcp/vscode', logo: '/vscode-logo.png', labelKey: 'vscodeLabel', summaryKey: 'vscodeSummary' },
  { href: '/docs/mcp/windsurf', logo: '/mcp-clients/windsurf-logo.png', labelKey: 'windsurfLabel', summaryKey: 'windsurfSummary' },
]

export default function DocsHome() {
  const t = useTranslations('docs.quickstart')
  const tNav = useTranslations('docs.nav')

  const toc = [
    { id: 'create-an-account', label: t('toc.createAnAccount') },
    { id: 'connect-your-mcp-client', label: t('toc.connectYourMcpClient') },
    { id: 'create-your-first-post', label: t('toc.createYourFirstPost') },
  ]

  return (
    <DocsPage toc={toc}>
      <div className="space-y-10">
        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">{t('title')}</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            {t('subtitle')}
          </p>
        </div>

        <div className="space-y-3" id="create-an-account">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('createAnAccount.heading')}</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            {t('createAnAccount.content')}
          </p>
        </div>

        <div className="space-y-5" id="connect-your-mcp-client">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('connectYourMcpClient.heading')}</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            {t('connectYourMcpClient.content')}
          </p>

          <div className="grid grid-cols-1 gap-3">
            {mcpClients.map((client) => (
              <Link key={client.href} href={client.href} className="group flex items-center gap-3 border border-[#2a2a2a] bg-[#0F0F0F] p-4 hover:border-palette-orange/40 transition-colors">
                <Image
                  src={client.logo}
                  alt={t(`connectYourMcpClient.${client.labelKey}`)}
                  width={24}
                  height={24}
                  className={`object-contain flex-shrink-0 ${client.invert ? 'brightness-0 invert opacity-70' : ''}`}
                />
                <div className="flex-1">
                  <span className="font-jetbrains text-[13px] font-semibold text-[#FAFAFA] group-hover:text-palette-orange transition-colors">{t(`connectYourMcpClient.${client.labelKey}`)}</span>
                  <p className="font-ibm-plex text-[12px] text-[#4B5563] mt-0.5">{t(`connectYourMcpClient.${client.summaryKey}`)}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>

        <div className="space-y-3" id="create-your-first-post">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('createYourFirstPost.heading')}</h2>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            {t('createYourFirstPost.content')}
          </p>
          <CodeBlock title="claude code" code={`> create a linkedin post about our new api launch`}>
            <pre className="font-jetbrains text-[13px] leading-relaxed">
              <span className="text-[#FAFAFA]">&gt; create a linkedin post about our new api launch</span>{'\n'}
              <span className="text-[#6B7280]">{'  using '}</span><span className="text-palette-orange">antwork.create_post</span><span className="text-[#6B7280]"> ...</span>{'\n\n'}
              <span className="text-[#6B7280]">{'  ['}</span><span className="text-palette-orange">done</span><span className="text-[#6B7280]">{'] post created \u2192 scheduled for 9:00am'}</span>{'\n'}
              <span className="text-[#6B7280]">{'  ['}</span><span className="text-[#06B6D4]">info</span><span className="text-[#6B7280]">{'] platforms: linkedin'}</span>
            </pre>
          </CodeBlock>
        </div>

        <div className="flex items-center justify-end pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/authentication" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">{tNav('next')}</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">{t('navNext')}</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
