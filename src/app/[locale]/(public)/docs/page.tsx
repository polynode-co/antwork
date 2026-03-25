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

        <div className="space-y-3" id="connect-your-mcp-client">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">{t('connectYourMcpClient.heading')}</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            Add the Antwork MCP server URL to your client. No API key needed — authentication is handled automatically via OAuth 2.1. Your browser will open for you to log in and approve permissions on first use.
          </p>
          <CodeBlock title="terminal" code={`claude mcp add antwork --transport http https://api.antwork.io/mcp`} />
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            {t.rich('connectYourMcpClient.linkText', {
              link: (chunks) => <Link href="/docs/mcp/claude-desktop" className="text-palette-orange hover:underline">{chunks}</Link>,
            })}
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
