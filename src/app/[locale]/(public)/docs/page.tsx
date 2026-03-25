'use client'

import { Link } from '@/i18n/routing'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'
import { useTranslations } from 'next-intl'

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
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            {t('createAnAccount.content')}
          </p>
        </div>

        <div className="space-y-5" id="connect-your-mcp-client">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('connectYourMcpClient.heading')}</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            {t('connectYourMcpClient.clientsIntro')}
          </p>

          {/* Claude Code */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="font-jetbrains text-xs text-palette-orange">›</span>
              <Link href="/docs/mcp/claude-code" className="font-jetbrains text-[13px] font-semibold text-[#FAFAFA] hover:text-palette-orange transition-colors">
                {t('connectYourMcpClient.claudeCodeLabel')}
              </Link>
            </div>
            <CodeBlock title="terminal" code={`claude mcp add antwork \\
  --transport http \\
  --header "X-API-Key: ak_your_key_here" \\
  https://api.antwork.io/mcp`} />
          </div>

          {/* Claude Desktop */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="font-jetbrains text-xs text-palette-orange">›</span>
              <Link href="/docs/mcp/claude-desktop" className="font-jetbrains text-[13px] font-semibold text-[#FAFAFA] hover:text-palette-orange transition-colors">
                {t('connectYourMcpClient.claudeDesktopLabel')}
              </Link>
            </div>
            <p className="font-ibm-plex text-[12px] text-[#4B5563] pl-5">{t('connectYourMcpClient.claudeDesktopPath')}</p>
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

          {/* Cursor */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="font-jetbrains text-xs text-palette-orange">›</span>
              <Link href="/docs/mcp/cursor" className="font-jetbrains text-[13px] font-semibold text-[#FAFAFA] hover:text-palette-orange transition-colors">
                {t('connectYourMcpClient.cursorLabel')}
              </Link>
            </div>
            <p className="font-ibm-plex text-[12px] text-[#4B5563] pl-5">{t('connectYourMcpClient.cursorPath')}</p>
            <CodeBlock title=".cursor/mcp.json" code={`{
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

          {/* Windsurf */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="font-jetbrains text-xs text-palette-orange">›</span>
              <Link href="/docs/mcp/windsurf" className="font-jetbrains text-[13px] font-semibold text-[#FAFAFA] hover:text-palette-orange transition-colors">
                {t('connectYourMcpClient.windsurfLabel')}
              </Link>
            </div>
            <p className="font-ibm-plex text-[12px] text-[#4B5563] pl-5">{t('connectYourMcpClient.windsurfPath')}</p>
            <CodeBlock title="windsurf mcp config" code={`{
  "mcpServers": {
    "antwork": {
      "serverUrl": "https://api.antwork.io/mcp",
      "headers": {
        "X-API-Key": "ak_your_key_here"
      }
    }
  }
}`} />
          </div>

          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            {t('connectYourMcpClient.detailedGuides')}
          </p>
        </div>

        <div className="space-y-3" id="create-your-first-post">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('createYourFirstPost.heading')}</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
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
